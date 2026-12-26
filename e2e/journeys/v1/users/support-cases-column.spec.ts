/**
 * Manage Support Cases column — V1 Users list (Tier A, read-only)
 *
 * Covers RHCLOUD-53297 case F2 against real stage.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DECISION TREE - Add your test here if:
 * ═══════════════════════════════════════════════════════════════════════════════
 *   ✓ It asserts the column's visibility gate on the V1 User Access list
 *
 * DO NOT add here if:
 *   ✗ It is the API contract, call counts or pagination → those are asserted once, on the
 *     V2 list (../../v2/users/support-cases-column.spec.ts). Both lists render the SAME
 *     `src/shared/components/SupportCasesToggle.tsx` through the SAME
 *     `useSupportCasesPermissions` hook, so re-running the API-contract and call-count cases here would buy a second
 *     stage round trip and no new information.
 *   ✗ It edits an email                                 → user-email-edit.spec.ts
 *   ✗ It writes a permission                            → ../support-cases-write/ (Tier B)
 *   ✗ It only views/filters the users list              → user-list.spec.ts
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SAFETY — infrastructure, not precautions
 * ═══════════════════════════════════════════════════════════════════════════════
 * 1. `blockAccountUserWrites()` aborts both single-user writes (permissions and email) in
 *    every test here; reads on the same host pass through.
 * 2. Toggles are located by one username's exact accessible name, never a regex.
 * 3. No test in this file clicks a support-cases toggle.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CAPABILITIES & PERSONAS (see TEST_PERSONAS.md)
 * ═══════════════════════════════════════════════════════════════════════════════
 * @capability manage-support-cases-column
 *
 * @personas
 *   - OrgAdmin (AUTH_V1_ORGADMIN) — sees the column
 *
 * The non-admin half of the gate is proved on the V2 list by AUTH_V2_USERVIEWER (F3).
 * V1's UserViewer reaches the same list through the same `orgAdmin` check, so repeating it
 * here would assert the same branch of the same shared hook a second time.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DATA PREREQUISITES
 * ═══════════════════════════════════════════════════════════════════════════════
 * @dependencies
 *   - AUTH: AUTH_V1_ORGADMIN
 *   - ENV:  `platform.rbac.common-auth-model` enabled in Unleash for the persona's org.
 *           Asserted against Unleash first, so if it is off the failure says so.
 *   - DATA: No seeded data required.
 */

import { expect, test } from '@playwright/test';
import { AUTH_V1_ORGADMIN, captureFeatureFlags } from '../../../utils';
import { E2E_TIMEOUTS } from '../../../utils/timeouts';
import { UsersPage } from '../../../pages/v1/UsersPage';
import {
  SupportCasesColumn,
  blockAccountUserWrites,
  expectCommonAuthModelEnabled,
  observeAccountApi,
} from '../../../pages/components/SupportCasesColumn';

test.describe('Manage Support Cases column (V1)', () => {
  test.describe('OrgAdmin', () => {
    test.use({ storageState: AUTH_V1_ORGADMIN });

    /**
     * F2. V1 and V2 build their column lists independently — V1 swaps in a whole alternate
     * `columnsWithSupportCases` array, V2 filters one key out of its column order — so the
     * gate genuinely is implemented twice and has to be asserted twice.
     *
     * The flag assertion runs first for the same reason as on the V2 side: with the flag
     * off, a missing column and a broken column look identical.
     */
    test('Column renders on the V1 Users list [OrgAdmin]', async ({ page }) => {
      const blockedWrites = await blockAccountUserWrites(page);
      const featureFlags = captureFeatureFlags(page);
      const accountApi = observeAccountApi(page);

      const usersPage = new UsersPage(page);
      const supportCases = new SupportCasesColumn(page);

      await usersPage.goto();
      await usersPage.tableComponent.waitForData();

      await expectCommonAuthModelEnabled(featureFlags);
      await expect(supportCases.header).toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });

      // The column is only meaningful if its rows resolve: the toggle disables itself when
      // the bulk fetch seeded nothing, so a rendered-but-dead column would still pass a
      // header-only assertion.
      await accountApi.waitForSearches(1, E2E_TIMEOUTS.SLOW_DATA);
      const reported = accountApi.searches[0].entries.find((e) => e.user?.username && Array.isArray(e.permissions));
      expect(reported, 'The bulk search returned no usable entry, so no row can render a real toggle state.').toBeDefined();

      await supportCases.waitForToggle(reported!.user!.username!);
      await expect(supportCases.toggleFor(reported!.user!.username!)).toBeEnabled();

      expect(blockedWrites(), 'A read-only test attempted a write to the account API.').toEqual([]);
    });
  });
});
