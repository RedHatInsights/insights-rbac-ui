/**
 * Page Object for V1 Users Page
 *
 * Encapsulates all interactions with the V1 Users page at:
 * /iam/user-access/users
 *
 * V1 uses page navigation for detail views (not drawer like V2).
 * Users are managed externally (SSO), so no CRUD operations.
 */

import { type Locator, type Page, expect } from '@playwright/test';
import { iamUrl, setupPage, v1 } from '../../utils';
import { E2E_TIMEOUTS } from '../../utils/timeouts';
import { TableComponent } from '../components/TableComponent';

const USERS_URL = iamUrl(v1.users.link());

export class UsersPage {
  readonly page: Page;
  readonly tableComponent: TableComponent;

  constructor(page: Page) {
    this.page = page;
    this.tableComponent = new TableComponent(page);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Navigation
  // ═══════════════════════════════════════════════════════════════════════════

  async goto(): Promise<void> {
    await setupPage(this.page);
    await expect(async () => {
      await this.page.goto(USERS_URL, { timeout: E2E_TIMEOUTS.SLOW_DATA });
      await expect(this.heading).toBeVisible({ timeout: E2E_TIMEOUTS.DETAIL_CONTENT });
    }).toPass({ timeout: E2E_TIMEOUTS.SETUP_PAGE_LOAD, intervals: [1_000, 2_000, 5_000] });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Locators
  // ═══════════════════════════════════════════════════════════════════════════

  get heading(): Locator {
    return this.page.getByRole('heading', { name: /users/i, level: 1 });
  }

  get table(): Locator {
    return this.tableComponent.grid;
  }

  get inviteButton(): Locator {
    return this.page.getByRole('button', { name: /invite/i });
  }

  get unauthorizedMessage(): Locator {
    return this.page.getByText(/You do not have access to/i);
  }

  // Columns
  get usernameColumn(): Locator {
    return this.page.getByRole('columnheader', { name: /username/i });
  }

  get statusColumn(): Locator {
    return this.page.getByRole('columnheader', { name: /status/i });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Table Actions
  // ═══════════════════════════════════════════════════════════════════════════

  async searchFor(username: string): Promise<void> {
    await this.tableComponent.search(username);
  }

  async clearSearch(): Promise<void> {
    await this.tableComponent.clearSearch();
  }

  getUserLink(username: string): Locator {
    return this.tableComponent.grid.getByRole('link', { name: username, exact: true });
  }

  async navigateToDetail(username: string): Promise<void> {
    await this.getUserLink(username).click();
    await expect(this.page).toHaveURL(/\/users\//, { timeout: E2E_TIMEOUTS.TABLE_DATA });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Detail Page
  // ═══════════════════════════════════════════════════════════════════════════

  getDetailHeading(username: string): Locator {
    return this.page.getByRole('heading', { name: username });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Email editing (detail page)
  //
  // Gated on `orgAdmin && common-auth-model && !isITLess && external_source_id` —
  // see `canEditEmail` in src/v1/features/users/User.tsx.
  //
  // SAFETY: saving POSTs a real address to the IT Account API for a real user in a
  // shared stage org. `editEmailSaveButton` exists so tests can assert its state;
  // read-only tests must leave via `cancelEditEmail()`, and must run behind
  // `blockAccountUserWrites()`.
  // ═══════════════════════════════════════════════════════════════════════════

  /** The "Email: <address>" row on the detail page, edit affordance included. */
  get emailField(): Locator {
    return this.page.locator('[data-ouia-component-id="user-email-field"]');
  }

  get editEmailButton(): Locator {
    return this.page.locator('[data-ouia-component-id="edit-user-email-button"]');
  }

  get editEmailModal(): Locator {
    return this.page.getByRole('dialog', { name: 'Edit email address' });
  }

  get editEmailInput(): Locator {
    return this.editEmailModal.getByRole('textbox', { name: 'Email address' });
  }

  /** Provided for asserting state. Clicking this writes to a real user. */
  get editEmailSaveButton(): Locator {
    return this.editEmailModal.locator('[data-ouia-component-id="edit-user-email-save"]');
  }

  get editEmailCancelButton(): Locator {
    return this.editEmailModal.locator('[data-ouia-component-id="edit-user-email-cancel"]');
  }

  async openEditEmailModal(): Promise<void> {
    await expect(this.editEmailButton).toBeVisible({ timeout: E2E_TIMEOUTS.DETAIL_CONTENT });
    await this.editEmailButton.click();
    await expect(this.editEmailModal).toBeVisible({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });
  }

  /** Every test that opens the modal must exit this way, with closure asserted. */
  async cancelEditEmail(): Promise<void> {
    await this.editEmailCancelButton.click();
    await expect(this.editEmailModal).toBeHidden({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });
  }

  /** Strip the "Email:" label, leaving the address (or the "-" placeholder). */
  private async emailFieldValue(): Promise<string> {
    return (await this.emailField.innerText()).replace(/^\s*Email:\s*/i, '').trim();
  }

  /**
   * The address currently shown on the detail page, with the "Email:" label stripped.
   *
   * Waits for a SETTLED value. While the principals query is in flight, User.tsx renders the
   * label plus a `<Skeleton>` — so the container is already visible but its text is just
   * "Email:", and a naive read returns `''` for a beat after every navigation. A caller
   * polling across a reload would then compare against `''` forever and report the backend
   * as never having picked up a write, when the page simply had not finished loading.
   *
   * Settled means either a real address or the explicit "-" the component renders for a user
   * with no email, both of which are answers; `''` is only ever the loading state.
   */
  async readDisplayedEmail(): Promise<string> {
    await expect(this.emailField).toBeVisible({ timeout: E2E_TIMEOUTS.DETAIL_CONTENT });
    await expect
      .poll(() => this.emailFieldValue(), {
        message: 'The email field never rendered a value — the principals query may have failed.',
        timeout: E2E_TIMEOUTS.DETAIL_CONTENT,
      })
      .not.toBe('');
    return this.emailFieldValue();
  }

  async navigateBackToList(): Promise<void> {
    const usersBreadcrumb = this.page.getByRole('link', { name: /users/i });
    if (await usersBreadcrumb.isVisible().catch(() => false)) {
      await usersBreadcrumb.click();
    } else {
      await this.page.goto(USERS_URL);
    }
    await expect(this.heading).toBeVisible();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // User Management (Activate/Deactivate)
  // ═══════════════════════════════════════════════════════════════════════════

  get bulkActionsButton(): import('@playwright/test').Locator {
    return this.tableComponent.bulkActionsButton;
  }

  async selectUserRows(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await this.tableComponent.selectRowByIndex(i);
      await this.page.waitForTimeout(E2E_TIMEOUTS.QUICK_SETTLE);
    }
  }

  async openBulkActions(): Promise<void> {
    await this.tableComponent.openBulkActions();
  }

  async deactivateSelectedUsers(): Promise<void> {
    await this.tableComponent.openBulkActions();
    await this.tableComponent.clickBulkAction(/deactivate/i);

    // Confirm in modal
    const modal = this.page.getByRole('dialog').first();
    await expect(modal).toBeVisible({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });

    const confirmCheckbox = modal.getByRole('checkbox', { name: /yes, i confirm/i });
    await confirmCheckbox.click();

    await modal.getByRole('button', { name: /deactivate/i }).click();
    await expect(modal).not.toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });
  }

  async activateSelectedUsers(): Promise<void> {
    await this.tableComponent.openBulkActions();
    await this.tableComponent.clickBulkAction(/activate/i);

    // Confirm in modal
    const modal = this.page.getByRole('dialog').first();
    await expect(modal).toBeVisible({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });

    const confirmCheckbox = modal.getByRole('checkbox', { name: /yes, i confirm/i });
    await confirmCheckbox.click();

    await modal.getByRole('button', { name: /activate/i }).click();
    await expect(modal).not.toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // User Invitation
  // ═══════════════════════════════════════════════════════════════════════════

  async openInviteModal(): Promise<void> {
    await this.inviteButton.click();
    await expect(this.page.getByRole('dialog')).toBeVisible({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });
  }

  async fillInviteForm(emails: string[], options?: { makeOrgAdmin?: boolean }): Promise<void> {
    const modal = this.page.getByRole('dialog').first();
    await expect(modal).toBeVisible({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });

    // Wait for modal to fully render
    await modal.getByRole('heading', { name: /invite new users/i }).waitFor({ timeout: E2E_TIMEOUTS.DIALOG_CONTENT });

    // Fill emails
    const emailInput = modal.getByRole('textbox', { name: /enter the e-mail addresses/i });
    await emailInput.fill(emails.join(', '));

    // Optional: Make org admin
    if (options?.makeOrgAdmin) {
      const orgAdminCheckbox = modal.getByRole('checkbox', { name: /organization administrators/i });
      await orgAdminCheckbox.click();
    }
  }

  async submitInvite(): Promise<void> {
    const modal = this.page.getByRole('dialog').first();
    const submitButton = modal.getByRole('button', { name: /invite new users/i });
    await expect(submitButton).toBeEnabled({ timeout: E2E_TIMEOUTS.BUTTON_STATE });
    await submitButton.click();
    await expect(modal).not.toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });
  }

  async inviteUsers(emails: string[], options?: { makeOrgAdmin?: boolean }): Promise<void> {
    await this.openInviteModal();
    await this.fillInviteForm(emails, options);
    await this.submitInvite();
  }

  async verifySuccess(): Promise<void> {
    await expect(this.page.getByText(/success/i).first()).toBeVisible({ timeout: E2E_TIMEOUTS.TABLE_DATA });
  }
}
