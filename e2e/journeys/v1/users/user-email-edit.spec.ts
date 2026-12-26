/**
 * Edit user email address — V1 user detail page (Tier A, read-only)
 *
 * Covers RHCLOUD-53297 case F7 against real stage.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DECISION TREE - Add your test here if:
 * ═══════════════════════════════════════════════════════════════════════════════
 *   ✓ It asserts the edit-email affordance's presence, gating, or modal contents
 *
 * DO NOT add here if:
 *   ✗ It SAVES an email — that is a real, user-visible mutation of a shared persona
 *     → ../support-cases-write/support-cases-write.spec.ts (Tier B, env-gated)
 *   ✗ It asserts field validation, error toasts, or the mutation's cache patch — all of
 *     that is deterministic against a mock and already lives in EditUserEmailModal.stories.tsx
 *   ✗ It is the Manage Support Cases column → support-cases-column.spec.ts
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SAFETY — infrastructure, not precautions
 * ═══════════════════════════════════════════════════════════════════════════════
 * Saving POSTs a new address to the IT Account API for a real user in a shared stage org,
 * and the write is the same URL as the detail read, differing only by method.
 *
 * 1. `blockAccountUserWrites()` aborts it in every test here.
 * 2. Save is located only to assert it exists and is reachable. It is never clicked.
 * 3. Every test that opens the modal cancels out of it explicitly, with closure asserted.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CAPABILITIES & PERSONAS (see TEST_PERSONAS.md)
 * ═══════════════════════════════════════════════════════════════════════════════
 * @capability edit-user-email
 *
 * @personas
 *   - OrgAdmin (AUTH_V1_ORGADMIN) — the only persona the affordance renders for
 *
 * V2 has no edit-email affordance: `EditUserEmailModal` is imported only by
 * src/v1/features/users/User.tsx, and the V2 `UserDetailsDrawer` has none. Whether that is
 * a gap in the feature or in RHCLOUD-52168's acceptance criteria is an open question on the
 * epic — until it is answered there is nothing on the V2 side to test.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DATA PREREQUISITES
 * ═══════════════════════════════════════════════════════════════════════════════
 * @dependencies
 *   - AUTH: AUTH_V1_ORGADMIN
 *   - ENV:  `platform.rbac.common-auth-model` enabled for the persona's org — the
 *           affordance is gated on it exactly as the support-cases column is.
 *   - DATA: `seededUsers[0]` from e2e/fixtures/seed-v1.json. A non-admin fixture user,
 *           deliberately not the acting admin.
 */

import { expect, test } from '@playwright/test';
import { AUTH_V1_ORGADMIN, captureFeatureFlags, getSeededUsername } from '../../../utils';
import { E2E_TIMEOUTS } from '../../../utils/timeouts';
import { UsersPage } from '../../../pages/v1/UsersPage';
import { blockAccountUserWrites, expectCommonAuthModelEnabled } from '../../../pages/components/SupportCasesColumn';

const TARGET_USERNAME = getSeededUsername(0, 'v1');

test.describe('Edit user email (V1)', () => {
  test.describe('OrgAdmin', () => {
    test.use({ storageState: AUTH_V1_ORGADMIN });

    /**
     * F7. Read-only: open, assert the field is prepopulated with the address the detail page
     * already shows, cancel.
     *
     * Prepopulation is the one thing worth proving against the real app. The modal seeds its
     * state from `user.email` on the principals record, while the save targets the account
     * API keyed by `external_source_id` — two different backends for one user. If the detail
     * page can render an address that the modal cannot seed from, an admin opening this
     * dialog to make a small correction is shown a blank or stale field and can overwrite a
     * good address with it.
     */
    test('Edit affordance opens a prepopulated modal [OrgAdmin]', async ({ page }) => {
      test.skip(!TARGET_USERNAME, 'seededUsers[0] not configured in e2e/fixtures/seed-v1.json');

      const blockedWrites = await blockAccountUserWrites(page);
      const featureFlags = captureFeatureFlags(page);

      const usersPage = new UsersPage(page);

      await usersPage.goto();
      await usersPage.searchFor(TARGET_USERNAME!);
      await usersPage.navigateToDetail(TARGET_USERNAME!);
      await expect(usersPage.getDetailHeading(TARGET_USERNAME!)).toBeVisible({ timeout: E2E_TIMEOUTS.DETAIL_CONTENT });

      // Asserted before the affordance, so "flag off for this org" cannot be misread as
      // "the edit button is missing".
      await expectCommonAuthModelEnabled(featureFlags);

      const displayedEmail = await usersPage.readDisplayedEmail();
      expect(displayedEmail, `No email is shown for ${TARGET_USERNAME}, so there is nothing to prepopulate.`).not.toBe('-');

      await usersPage.openEditEmailModal();

      await test.step('The field is seeded from the saved address', async () => {
        await expect(usersPage.editEmailInput).toHaveValue(displayedEmail);
      });

      await test.step('Save is present and reachable, and is not clicked', async () => {
        await expect(usersPage.editEmailSaveButton).toBeEnabled({ timeout: E2E_TIMEOUTS.BUTTON_STATE });
      });

      await usersPage.cancelEditEmail();

      // Cancelling must leave the saved address untouched — this is the assertion that the
      // read-only promise of this tier actually held.
      expect(await usersPage.readDisplayedEmail()).toBe(displayedEmail);
      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });
  });
});
