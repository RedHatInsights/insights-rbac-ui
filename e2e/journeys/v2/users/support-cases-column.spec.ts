/**
 * Manage Support Cases column — V2 Users list (Tier A, read-only)
 *
 * Covers RHCLOUD-53297 cases F1, F3, F4 and F5 against real stage.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DECISION TREE - Add your test here if:
 * ═══════════════════════════════════════════════════════════════════════════════
 *   ✓ It needs the REAL account API — the live URL, body shape, auth header or CORS
 *   ✓ It asserts how many account-API calls a single page load makes
 *   ✓ It asserts the column's visibility gate for a persona on the V2 list
 *
 * DO NOT add here if:
 *   ✗ It is the same gate on the V1 list        → ../../v1/users/support-cases-column.spec.ts
 *   ✗ It writes a permission                    → ../../v1/support-cases-write/ (Tier B, gated)
 *   ✗ It re-tests toggle state logic a Storybook story already covers against a mock —
 *     that is cheaper and deterministic there, and nothing crosses a process boundary
 *   ✗ It only views/filters the users list      → user-list.spec.ts
 *   ✗ It asserts the bulk query refetches when the visible page changes — that is
 *     query-key logic, deterministic against a mock, and belongs in a story
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * WHY THIS FILE EXISTS
 * ═══════════════════════════════════════════════════════════════════════════════
 * Every Storybook case for this feature runs against MSW handlers the team wrote from the
 * same understanding as the code. If that understanding is wrong — `account_id` instead of
 * `org_id`, a body the server rejects, a cross-origin preflight that fails — all of them
 * still pass. F5 is the only test in the epic that can catch it, because it is the only one
 * that makes the request for real.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SAFETY — infrastructure, not precautions
 * ═══════════════════════════════════════════════════════════════════════════════
 * The column's toggle writes to a real user in a real shared stage org, and the write is
 * the same URL as the read, differing only by method.
 *
 * 1. `blockAccountUserWrites()` runs in every test here and aborts both single-user writes
 *    (permissions and email). The bulk search, the invite and every GET pass through.
 * 2. Toggles are located by one username's exact accessible name, never a regex — a row
 *    also carries the status switch and the org-admin switch.
 * 3. No test in this file clicks a support-cases toggle.
 * 4. Each test asserts the rail was never exercised, so a test that starts clicking the
 *    wrong thing fails loudly instead of being silently protected.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CAPABILITIES & PERSONAS (see TEST_PERSONAS.md)
 * ═══════════════════════════════════════════════════════════════════════════════
 * @capability manage-support-cases-column
 *
 * @personas
 *   - OrgAdmin   (AUTH_V2_ORGADMIN)   — sees the column
 *   - UserViewer (AUTH_V2_USERVIEWER) — reads the Users list WITHOUT being an org admin,
 *     so it is the only persona that can prove the column is gated rather than the page
 *     being inaccessible. RbacAdmin and ReadOnlyUser are both blocked from the page.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DATA PREREQUISITES
 * ═══════════════════════════════════════════════════════════════════════════════
 * @dependencies
 *   - AUTH: AUTH_V2_ORGADMIN, AUTH_V2_USERVIEWER
 *   - ENV:  `platform.rbac.common-auth-model` enabled in Unleash for the personas' org.
 *           F1 asserts this against Unleash first, so if it is off the failure says so
 *           instead of blaming the column.
 *   - DATA: No seeded data — asserts against whichever users the org already has.
 */

import { expect, test } from '@playwright/test';
import { AUTH_V2_ORGADMIN, AUTH_V2_USERVIEWER, captureFeatureFlags } from '../../../utils';
import { E2E_TIMEOUTS } from '../../../utils/timeouts';
import { UsersPage } from '../../../pages/v2/UsersPage';
import {
  type AccountSearchCall,
  PORTAL_MANAGE_CASES,
  SupportCasesColumn,
  blockAccountUserWrites,
  expectCommonAuthModelEnabled,
  observeAccountApi,
} from '../../../pages/components/SupportCasesColumn';

/**
 * Pick a row the API returned a real permissions array for, so assertions are made against
 * a user the server actually reported on rather than one the table happens to show.
 */
function firstReportedUser(search: AccountSearchCall): { username: string; permissions: string[] } {
  const entry = search.entries.find((e) => e.user?.username && Array.isArray(e.permissions));

  expect(
    entry,
    `The bulk search returned ${search.entries.length} entr(ies) but none carried both a username and a permissions array. ` +
      `The response shape has changed — see AccountUsersSearchResponse in src/shared/data/queries/users.ts.`,
  ).toBeDefined();

  return { username: entry!.user!.username!, permissions: entry!.permissions! };
}

test.describe('Manage Support Cases column (V2)', () => {
  // ═══════════════════════════════════════════════════════════════════════════
  // ORGADMIN — column renders, and the real API contract holds
  // ═══════════════════════════════════════════════════════════════════════════

  test.describe('OrgAdmin', () => {
    test.use({ storageState: AUTH_V2_ORGADMIN });

    // ─────────────────────────────────────────────────────────────────────────
    // F1 — Column renders for an org admin, and the flag-key regression guard
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * F1. Also the flag-key guard, which is why it asserts against Unleash first.
     *
     * The suite resolves flags from real stage Unleash with no override. If the key the app
     * requests does not exist there, or exists but is off for this org, the column silently
     * never renders — no error, nothing in the console. Storybook structurally cannot catch
     * either case: the stories mock the same constant the hook reads.
     *
     * A failure on the column assertion with the Unleash assertion passing means the column
     * itself is broken — check useUsersTableConfig.tsx before anything else.
     */
    test('Column renders on the V2 Users list [OrgAdmin]', async ({ page }) => {
      const blockedWrites = await blockAccountUserWrites(page);
      // Attached before navigating: reads the flags Chrome itself fetched, which is exactly
      // what the application acted on.
      const featureFlags = captureFeatureFlags(page);

      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      await usersPage.tableComponent.waitForData();

      await expectCommonAuthModelEnabled(featureFlags);
      await expect(supportCases.header).toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });

      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });

    // ─────────────────────────────────────────────────────────────────────────
    // F5 — The bulk search actually works against the real account API
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * F5. The case that justifies this whole card.
     *
     * Asserts four things a mock cannot: the URL is keyed by `org_id` on the real host, the
     * body is the `{ by: { ids } }` shape the server accepts, the request carries the bearer
     * token, and the cross-origin response is allowed. Then cross-checks that a row's toggle
     * reflects what the server actually said rather than the unchecked default.
     */
    test('Bulk permissions search succeeds against the real account API [OrgAdmin]', async ({ page }) => {
      const blockedWrites = await blockAccountUserWrites(page);
      const accountApi = observeAccountApi(page);

      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      await usersPage.tableComponent.waitForData();
      await accountApi.waitForSearches(1, E2E_TIMEOUTS.SLOW_DATA);

      const search = accountApi.searches[0];

      await test.step('The request reaches the right endpoint, authenticated', async () => {
        // `accounts/{X}` is org_id from the JWT, never account_id — the single most likely
        // way for this integration to be wrong while every mocked test stays green.
        expect(search.url).toMatch(/https:\/\/api\.access\.(stage\.)?redhat\.com\/account\/v1\/accounts\/\d+\/users\/search$/);
        // Regression guard: the invite endpoint shipped with a spurious /management prefix.
        expect(search.url).not.toContain('/management/');
        expect(search.hasBearerToken, 'The bulk search was sent without an Authorization: Bearer header.').toBe(true);
      });

      await test.step('The body is the shape the server accepts', async () => {
        expect(search.requestBody).toHaveProperty('by.ids');
        expect(Array.isArray(search.requestedIds)).toBe(true);
        expect(search.requestedIds!.length, 'The page asked for permissions for zero users.').toBeGreaterThan(0);
      });

      await test.step('The cross-origin response is allowed and successful', async () => {
        expect(accountApi.failures, 'An account-API request failed at the network layer — a CORS rejection lands here.').toEqual([]);
        expect(search.status).toBe(200);
        expect(search.allowOrigin, 'The response carried no Access-Control-Allow-Origin header.').not.toBeNull();
      });

      await test.step('A row renders the permission the server reported, not a default', async () => {
        const { username, permissions } = firstReportedUser(search);

        expect(
          search.entries.some((e) => (e.permissions?.length ?? 0) > 0),
          'Every user the account API returned has an empty permissions array. Either the org genuinely ' +
            'has no portal permissions anywhere — in which case this test proves nothing and the stage org ' +
            'needs fixing — or the response is not being parsed.',
        ).toBe(true);

        await supportCases.waitForToggle(username);
        await expect(supportCases.toggleFor(username)).toBeChecked({ checked: permissions.includes(PORTAL_MANAGE_CASES) });
      });

      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });

    // ─────────────────────────────────────────────────────────────────────────
    // F4 — One bulk search per page load, no N+1
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * F4. The whole point of `useSupportCasesPermissions` is that a page of users costs one
     * request. A regression to one GET per row would still render correctly and would still
     * pass every story — it would just quietly hit the account API's rate limit in
     * production, for an org large enough that nobody notices in stage.
     */
    test('One bulk search per page load, zero per-row GETs [OrgAdmin]', async ({ page }) => {
      const blockedWrites = await blockAccountUserWrites(page);
      const accountApi = observeAccountApi(page);

      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      await usersPage.tableComponent.waitForData();
      await accountApi.waitForSearches(1, E2E_TIMEOUTS.SLOW_DATA);

      // Settle before counting: a trailing N+1 would otherwise be counted as zero simply
      // because the assertion ran first. Waiting on a toggle resolving out of its loading
      // state is the user-visible end of the fetch.
      const { username } = firstReportedUser(accountApi.searches[0]);
      await supportCases.waitForToggle(username);

      expect(accountApi.searches, 'Expected exactly one bulk search for the page.').toHaveLength(1);
      expect(accountApi.detailGets, 'The page issued per-row GET .../users/{id} calls. The bulk search exists precisely to avoid that N+1.').toEqual(
        [],
      );

      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // USERVIEWER — column is gated, and the API is not called at all
  // ═══════════════════════════════════════════════════════════════════════════

  test.describe('UserViewer', () => {
    test.use({ storageState: AUTH_V2_USERVIEWER });

    /**
     * F3. UserViewer can read the Users list but is not an org admin, which is the only
     * combination that proves the column is gated rather than the page being inaccessible.
     *
     * Asserting the bulk search never fires matters as much as the column being absent: a
     * gate applied only at render time would still leak every user's portal permissions to
     * someone who may not administer them.
     */
    test('Column is absent for a non-admin viewer [UserViewer]', async ({ page }) => {
      const blockedWrites = await blockAccountUserWrites(page);
      const accountApi = observeAccountApi(page);

      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      // The table must be populated before asserting absence — `toHaveCount(0)` resolves
      // immediately against a page that has not rendered, and would pass for the wrong reason.
      await usersPage.tableComponent.waitForData();
      await expect(usersPage.usernameColumn).toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });

      await expect(supportCases.header).toHaveCount(0);
      expect(accountApi.searches, 'A non-admin triggered the portal-permissions bulk fetch.').toEqual([]);
      expect(accountApi.detailGets, 'A non-admin triggered a portal-permissions read.').toEqual([]);

      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });
  });
});
