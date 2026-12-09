/**
 * Account API write round-trips — Tier B (mutates real stage data)
 *
 * Covers RHCLOUD-53297 cases F8 and F9.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * WHY THIS IS ITS OWN PROJECT (and why that is no longer about danger)
 * ═══════════════════════════════════════════════════════════════════════════════
 * These tests run alongside the rest of the suite. No E2E runs on a PR automatically —
 * the only pipeline that runs any of it is `insights-rbac-ui-full-test-run.yaml`, gated on
 * a human commenting `/run-heavy-tests` — so an extra env-var gate here was a second lock
 * on a door only a person can open. It was removed.
 *
 * The separate `v1-support-cases-write` project survives for two operational reasons that
 * cannot be expressed anywhere else:
 *
 *   1. `retries: 0`. The root config retries twice in CI, and a retry would re-run a write
 *      against state a dead attempt may have left half-restored. F8 derives its baseline
 *      from whatever it reads, so a retry after a mid-flight death would take the MUTATED
 *      value as the baseline and "restore" to the wrong thing. This is the one way the
 *      design can quietly corrupt the account, and the only guard against it is not
 *      retrying.
 *   2. A longer timeout, because each case polls an eventually-consistent API twice.
 *
 *   Run just this tier:  npm run e2e:support-cases:write
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * WHAT MAKES THIS TIER CHEAP, AND WHAT STILL NEEDS CARE
 * ═══════════════════════════════════════════════════════════════════════════════
 * Cheap: both writes are plain, fully reversible field updates against an account that
 * exists for no other purpose. Nothing here is a one-way door — there is no equivalent of
 * the conversion opt-in's `v2_write_activated_at`, no org is consumed, and a run can be
 * repeated indefinitely. A crashed run self-heals: F9 strips its own tag before computing
 * a baseline, and F8 reads whatever state it finds.
 *
 * It still writes to a live account over a live API, so:
 *
 *   1. The original value is read FIRST, and restored in a `finally` — not an `afterEach`,
 *      which a crash between the write and the assertion can skip.
 *   2. The restore goes straight to the account API with the token and URL captured from
 *      the application's own write, so it does not depend on the page still being usable.
 *   3. The target is `mutationTargetUser` from the seed fixture — an account that exists
 *      only to be mutated. It is never the acting admin, is asserted on by no other spec,
 *      and holds no credentials in the Vault blob or in any `.env` file. That last part is
 *      the durable safeguard: a user with no stored password cannot quietly be adopted as a
 *      login persona later, which is how `iqe_rbac_v1_normal` came to be simultaneously the
 *      ReadOnlyUser identity, a seeded group member and a read-only spec's subject.
 *   4. Assertions compare the FULL permissions array, not just the one flag. Catching the
 *      read-modify-write clobbering a user's other portal permissions is the entire reason
 *      this tier is worth its risk — a mocked test cannot prove the server kept them.
 *   5. Re-reads POLL. The account API is read-after-write inconsistent, so a single
 *      assertion after reload is a coin flip (see users.ts, the comments on
 *      `useToggleManageSupportCasesMutation.onSuccess`).
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DECISION TREE - Add your test here if:
 * ═══════════════════════════════════════════════════════════════════════════════
 *   ✓ It performs a REVERSIBLE write against the real IT Account API and restores it
 *
 * DO NOT add here if:
 *   ✗ It is read-only → ../users/support-cases-column.spec.ts, ../users/user-email-edit.spec.ts
 *   ✗ It is NOT reversible. In particular: inviting a user with the support-cases box
 *     checked creates a real user in the stage org with no teardown. That stays out of
 *     scope until RHCLOUD-51470 (on-demand stage user creation) lands.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CAPABILITIES & PERSONAS (see TEST_PERSONAS.md)
 * ═══════════════════════════════════════════════════════════════════════════════
 * @capability manage-support-cases-write, edit-user-email-write
 *
 * @personas
 *   - OrgAdmin (AUTH_V1_ORGADMIN) acting ON `mutationTargetUser`, a dedicated account that
 *     exists for no other purpose and that the suite never logs in as
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DATA PREREQUISITES
 * ═══════════════════════════════════════════════════════════════════════════════
 * @dependencies
 *   - AUTH: AUTH_V1_ORGADMIN
 *   - ENV:  `platform.rbac.common-auth-model` enabled for the org
 *   - DATA: `mutationTargetUser` in e2e/fixtures/seed-v1.json. The account must be ACTIVE —
 *           an inactive user's support-cases toggle renders disabled (SupportCasesToggle.tsx),
 *           so F8 cannot click it. Absent or misconfigured, every test here skips.
 */

import { type APIRequestContext, expect, test } from '@playwright/test';
import { AUTH_V1_ORGADMIN, getMutationTargetUsername } from '../../../utils';
import { E2E_TIMEOUTS } from '../../../utils/timeouts';
import { UsersPage } from '../../../pages/v1/UsersPage';
import { type AccountApiObserver, PORTAL_MANAGE_CASES, SupportCasesColumn, observeAccountApi } from '../../../pages/components/SupportCasesColumn';

/**
 * The dedicated mutation target — never `seededUsers[0]`, which is the ReadOnlyUser login
 * identity. Undefined means no target is configured and every test here skips; there is no
 * fallback on purpose.
 */
const TARGET_USERNAME = getMutationTargetUsername('v1');

/**
 * Suffix appended to the local part of the address, so a leftover from a crashed run is
 * self-identifying and strippable.
 *
 * A suffix rather than a `+tag`: the target's address is already plus-addressed
 * (`platform-experience-ui+normalmutableuser-stage@redhat.com`), and appending a second `+`
 * would produce `local+tag1+tag2@domain`. That is syntactically legal and most providers
 * route it fine, but it is needlessly fragile against an email validator on the account
 * API's side. Extending the existing tag keeps exactly one `+` and the same mailbox.
 */
const EMAIL_TAG = '-rbac-e2e';

/** Backoff for the eventually-consistent re-read. Front-loaded: usually it settles fast. */
const CONSISTENCY_INTERVALS = [2_000, 3_000, 5_000, 5_000, 10_000, 10_000];

/**
 * Restore a field directly against the account API, bypassing the UI.
 *
 * Takes the URL and bearer token the application itself used, so teardown works even if
 * the page is wedged or the test failed mid-flow. The DTO accepts only the field being
 * changed — including `id`/`username`/`roles` is rejected with 400 "Failed to read request".
 */
async function restoreAccountUserField(
  request: APIRequestContext,
  write: { url: string; bearerToken: string | undefined },
  data: Record<string, unknown>,
): Promise<void> {
  const response = await request.post(write.url, {
    headers: { Authorization: `Bearer ${write.bearerToken}`, 'Content-Type': 'application/json' },
    data,
  });

  expect(
    response.ok(),
    `TEARDOWN FAILED (${response.status()}): could not restore ${Object.keys(data).join(', ')} at ${write.url}. ` +
      `A shared stage persona has been left in a modified state and needs manual repair.`,
  ).toBe(true);
}

/**
 * Reload the filtered list and return the permissions the server now reports.
 *
 * A full reload, not a refetch: the mutation deliberately writes the server's response
 * into the cache without invalidating, so only a fresh page proves the value persisted
 * rather than being remembered client-side.
 */
async function reloadAndReadPermissions(usersPage: UsersPage, accountApi: AccountApiObserver, username: string): Promise<string[] | undefined> {
  const before = accountApi.searches.length;
  await usersPage.goto();
  await usersPage.searchFor(username);
  await accountApi.waitForSearches(before + 1, E2E_TIMEOUTS.SLOW_DATA);
  return accountApi.permissionsFor(username);
}

test.describe('Account API write round-trips (Tier B)', () => {
  // Serial, not parallel. The root config sets `fullyParallel` outside CI, which parallelises
  // tests WITHIN a file as well as across them — and both cases below perform a
  // read-modify-write against the same single account. They touch different fields
  // (permissions vs email) so they would most likely not clobber each other, but two
  // read-modify-write flows and two polling loops on one user is not something to leave to
  // "most likely".
  test.describe.configure({ mode: 'serial' });

  test.skip(
    !TARGET_USERNAME,
    'No mutationTargetUser configured in e2e/fixtures/seed-v1.json. This fails closed on purpose — ' +
      'there is no fallback, because falling back to seededUsers[0] would write to a login persona.',
  );

  test.describe('OrgAdmin', () => {
    test.use({ storageState: AUTH_V1_ORGADMIN });

    // ─────────────────────────────────────────────────────────────────────────
    // F8 — Grant → reload → persisted → revoke → original state restored
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * F8. The toggle is a read-modify-write: it takes the cached permissions array, adds or
     * removes one string, and POSTs the whole array back. If the base array is ever wrong
     * or empty, the write silently strips every other portal permission the user had.
     *
     * Against a mock that is unprovable — the mock returns whatever the handler was told to.
     * Only a real round trip can show the server kept the rest.
     */
    test('Support-cases permission round-trips and leaves the rest of the array intact [SupportCasesWrite]', async ({ page }) => {
      const accountApi = observeAccountApi(page);
      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      await usersPage.searchFor(TARGET_USERNAME!);
      await accountApi.waitForSearches(1, E2E_TIMEOUTS.SLOW_DATA);
      await supportCases.waitForToggle(TARGET_USERNAME!);

      // Read the original FIRST — everything below restores to this.
      const original = accountApi.permissionsFor(TARGET_USERNAME!);
      expect(original, `The account API reported no permissions array for ${TARGET_USERNAME}; there is no baseline to restore to.`).toBeDefined();

      const grant = !original!.includes(PORTAL_MANAGE_CASES);
      const expected = grant ? [...original!, PORTAL_MANAGE_CASES] : original!.filter((p) => p !== PORTAL_MANAGE_CASES);

      try {
        await test.step(`${grant ? 'Grant' : 'Revoke'} the permission through the UI`, async () => {
          const writeResponse = page.waitForResponse(
            (response) => response.request().method() === 'POST' && /\/account\/v1\/accounts\/\d+\/users\/\d+$/.test(response.url()),
            { timeout: E2E_TIMEOUTS.MUTATION_COMPLETE },
          );

          await supportCases.clickToggle(TARGET_USERNAME!);
          expect((await writeResponse).status(), 'The account API rejected the permissions write.').toBe(200);
        });

        await test.step('The server reports the new state after a full reload', async () => {
          await expect
            .poll(async () => (await reloadAndReadPermissions(usersPage, accountApi, TARGET_USERNAME!))?.includes(PORTAL_MANAGE_CASES), {
              message:
                'The account API never reported the write. It is read-after-write inconsistent, so this polls — ' +
                'a persistent failure means the write did not stick, not that it was slow.',
              timeout: E2E_TIMEOUTS.ACCOUNT_API_CONSISTENCY,
              intervals: CONSISTENCY_INTERVALS,
            })
            .toBe(grant);

          // The clobber check: every other portal permission must have survived.
          const settled = accountApi.permissionsFor(TARGET_USERNAME!)!;
          expect([...settled].sort(), 'The read-modify-write changed permissions other than portal_manage_cases.').toEqual([...expected].sort());

          await supportCases.waitForToggle(TARGET_USERNAME!);
          await expect(supportCases.toggleFor(TARGET_USERNAME!)).toBeChecked({ checked: grant });
        });

        await test.step('Reverting through the UI restores the original array', async () => {
          const writeResponse = page.waitForResponse(
            (response) => response.request().method() === 'POST' && /\/account\/v1\/accounts\/\d+\/users\/\d+$/.test(response.url()),
            { timeout: E2E_TIMEOUTS.MUTATION_COMPLETE },
          );

          await supportCases.clickToggle(TARGET_USERNAME!);
          expect((await writeResponse).status(), 'The account API rejected the reverting write.').toBe(200);

          await expect
            .poll(async () => (await reloadAndReadPermissions(usersPage, accountApi, TARGET_USERNAME!))?.includes(PORTAL_MANAGE_CASES), {
              message: 'The account API never reported the revert.',
              timeout: E2E_TIMEOUTS.ACCOUNT_API_CONSISTENCY,
              intervals: CONSISTENCY_INTERVALS,
            })
            .toBe(!grant);

          const reverted = accountApi.permissionsFor(TARGET_USERNAME!)!;
          expect([...reverted].sort(), 'The revert did not reproduce the original permissions array.').toEqual([...original!].sort());
        });
      } finally {
        // Belt and braces. If the revert step ran and passed this is a no-op write; if the
        // test died anywhere above, this is the only thing that puts the persona back.
        const lastWrite = accountApi.writes.at(-1);
        if (lastWrite) {
          await restoreAccountUserField(page.request, lastWrite, { permissions: original });
        }
      }
    });

    // ─────────────────────────────────────────────────────────────────────────
    // F9 — Email edit round-trip, then restore the original address
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * F9. The modal seeds from the RBAC principals record but saves to the account API, and
     * propagation back to principals is eventually consistent — which is exactly why the
     * mutation patches the cache instead of refetching. A real round trip is the only way to
     * see whether the address the admin typed is the address that ends up saved.
     *
     * The new address is a plus-tag on the original, so it routes to the same mailbox and a
     * leftover from a crashed run is self-identifying.
     */
    test('Email edit round-trips and the original address is restored [SupportCasesWrite]', async ({ page }) => {
      const accountApi = observeAccountApi(page);
      const usersPage = new UsersPage(page);

      await usersPage.goto();
      await usersPage.searchFor(TARGET_USERNAME!);
      await usersPage.navigateToDetail(TARGET_USERNAME!);
      await expect(usersPage.getDetailHeading(TARGET_USERNAME!)).toBeVisible({ timeout: E2E_TIMEOUTS.DETAIL_CONTENT });

      const displayed = await usersPage.readDisplayedEmail();
      expect(displayed, `No email is shown for ${TARGET_USERNAME}; there is no baseline to restore to.`).not.toBe('-');
      expect(displayed, `"${displayed}" is not a plausible address.`).toContain('@');

      // Strip any tag left by a crashed earlier run so the baseline is the real address.
      const original = displayed.replace(new RegExp(`${EMAIL_TAG}(?=@)`), '');
      const updated = original.replace('@', `${EMAIL_TAG}@`);

      try {
        await test.step('Save a tagged address', async () => {
          await usersPage.openEditEmailModal();
          await expect(usersPage.editEmailInput).toHaveValue(displayed);
          await usersPage.editEmailInput.fill(updated);

          const writeResponse = page.waitForResponse(
            (response) => response.request().method() === 'POST' && /\/account\/v1\/accounts\/\d+\/users\/\d+$/.test(response.url()),
            { timeout: E2E_TIMEOUTS.MUTATION_COMPLETE },
          );

          await usersPage.editEmailSaveButton.click();
          expect((await writeResponse).status(), 'The account API rejected the email write.').toBe(200);

          // The modal closes only on success — a failure leaves it open with an error toast.
          await expect(usersPage.editEmailModal).toBeHidden({ timeout: E2E_TIMEOUTS.MUTATION_COMPLETE });
          expect(await usersPage.readDisplayedEmail()).toBe(updated);
        });

        await test.step('The new address survives a full reload', async () => {
          // Polled, not asserted once: email propagation from the account API back to the
          // principals record the detail page reads is eventually consistent.
          await expect
            .poll(
              async () => {
                await usersPage.goto();
                await usersPage.searchFor(TARGET_USERNAME!);
                await usersPage.navigateToDetail(TARGET_USERNAME!);
                return usersPage.readDisplayedEmail();
              },
              {
                message: 'The principals record never picked up the new address.',
                timeout: E2E_TIMEOUTS.ACCOUNT_API_CONSISTENCY,
                intervals: CONSISTENCY_INTERVALS,
              },
            )
            .toBe(updated);
        });
      } finally {
        const lastWrite = accountApi.writes.at(-1);
        if (lastWrite) {
          await restoreAccountUserField(page.request, lastWrite, { email: original });
        }
      }
    });
  });
});
