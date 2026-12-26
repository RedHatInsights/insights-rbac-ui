/**
 * Shared page object for the "Manage Support Cases" column (RHCLOUD-53297).
 *
 * The column renders identically on both Users lists — it is the same
 * `src/shared/components/SupportCasesToggle.tsx` in both places:
 *   - V1 User Access      /iam/user-access/users                            (UsersListNotSelectable.tsx)
 *   - V2 Access Mgmt      /iam/access-management/users-and-user-groups/users (useUsersTableConfig.tsx)
 *
 * Visibility gate in both: `platform.rbac.common-auth-model` AND `orgAdmin` AND `!isITLess`.
 *
 * ─── SAFETY ─────────────────────────────────────────────────────────────────────
 * Every write this column can reach mutates a REAL user in a REAL shared stage org:
 *
 *   POST .../account/v1/accounts/{org_id}/users/{user_id}   permissions array (the toggle)
 *   POST .../account/v1/accounts/{org_id}/users/{user_id}   email             (the edit modal)
 *
 * Both writes are the SAME URL as the detail GET and differ only by method, and the bulk
 * read (`.../users/search`) and the invite (`.../users/invite`) are POSTs to sibling paths.
 * `blockAccountUserWrites()` is therefore method- AND path-discriminating: it aborts only
 * the two writes and lets every read through. It is mandatory in every read-only (Tier A)
 * test, so a stray click cannot mutate a real user even if a test is wrong.
 *
 * `toggleFor()` pins to a single username's accessible name. Never locate a toggle with a
 * loose regex — a row carries the status switch and the org-admin switch as well, and
 * "the first switch" writes to a different API.
 */

import { type Locator, type Page, expect } from '@playwright/test';
import { type FlagCapture, expectFlagEnabled } from '../../utils';
import { E2E_TIMEOUTS } from '../../utils/timeouts';

// ═══════════════════════════════════════════════════════════════════════════
// Contract constants — must match the application
// ═══════════════════════════════════════════════════════════════════════════

/** Unleash toggle gating the column. Must match `src/capabilities/useCommonAuthModel.ts`. */
export const COMMON_AUTH_MODEL_FLAG = 'platform.rbac.common-auth-model';

/** Presence of this string in a user's `permissions` array IS the granted state. */
export const PORTAL_MANAGE_CASES = 'portal_manage_cases';

/** Column header copy, owned by `messages.manageSupportCases` in `src/Messages.js`. */
export const MANAGE_SUPPORT_CASES_COLUMN = 'Manage Support Cases';

/** Accessible name of a row's toggle, owned by `SupportCasesToggle.tsx`. */
export const toggleAccessibleName = (username: string): string => `Toggle manage support cases for ${username}`;

/** Matches the account API on stage and production, any org id. */
const ACCOUNT_API_USER = /https:\/\/api\.access\.(stage\.)?redhat\.com\/account\/v1\/accounts\/[^/]+\/users\/([^/?#]+)$/;

/** Sibling POST paths under `/users/` that are NOT writes to a single user. */
const NON_WRITE_USER_PATHS = new Set(['search', 'invite']);

/** Every account-API call under `/users/` — the surface `blockAccountUserWrites` filters. */
const ACCOUNT_API_USERS = /https:\/\/api\.access\.(stage\.)?redhat\.com\/account\/v1\/accounts\/[^/]+\/users\//;

/** The last `/users/<segment>` of an account-API URL, or null if it is not that shape. */
function accountUserSegment(url: string): string | null {
  return ACCOUNT_API_USER.exec(url)?.[2] ?? null;
}

/** True for the two single-user writes: the permissions POST and the email POST. */
function isSingleUserWrite(url: string, method: string): boolean {
  if (method !== 'POST') return false;
  const segment = accountUserSegment(url);
  return segment !== null && !NON_WRITE_USER_PATHS.has(segment);
}

// ═══════════════════════════════════════════════════════════════════════════
// Safety rail 1 — abort both writes
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Abort the permissions write and the email write so no read-only test can mutate a real
 * user. Reads on the same host pass through untouched: the bulk search POST, the invite
 * POST, and every GET.
 *
 * Call before navigating. Returns a getter for the blocked calls so a test can assert the
 * rail was never actually needed.
 */
export async function blockAccountUserWrites(page: Page): Promise<() => string[]> {
  const blocked: string[] = [];

  await page.route(ACCOUNT_API_USERS, async (route, request) => {
    if (isSingleUserWrite(request.url(), request.method())) {
      blocked.push(request.url());
      console.error(`[SAFETY RAIL] Blocked a POST to ${request.url()} — a read-only test tried to write to a real user.`);
      return route.abort();
    }
    return route.fallback();
  });

  return () => blocked;
}

// ═══════════════════════════════════════════════════════════════════════════
// Account API observation
// ═══════════════════════════════════════════════════════════════════════════

/** One entry of the bulk search response body. */
export interface AccountSearchEntry {
  user?: { id?: string | number; username?: string; roles?: string[] };
  permissions?: string[];
}

/** Everything a test needs to judge one real bulk-search round trip. */
export interface AccountSearchCall {
  url: string;
  /** The ids the app asked for — the `{ by: { ids: [...] } }` body shape. */
  requestedIds: string[] | undefined;
  /** Raw request body, so a test can assert the shape rather than just the ids. */
  requestBody: unknown;
  /** Whether the request carried `Authorization: Bearer …`. */
  hasBearerToken: boolean;
  /** Bearer token value, for Tier B teardown that must not depend on the UI. */
  bearerToken: string | undefined;
  status: number;
  /** Present on a successful cross-origin response; absent means CORS did not allow us. */
  allowOrigin: string | null;
  entries: AccountSearchEntry[];
}

/**
 * A single-user write the page attempted — the permissions POST or the email POST.
 *
 * The captured URL and token are what makes Tier B teardown independent of the UI: a
 * restore can be issued directly against the same endpoint even if the page is wedged.
 */
export interface AccountWriteCall {
  url: string;
  body: unknown;
  bearerToken: string | undefined;
}

export interface AccountApiObserver {
  /** Successful bulk searches, in order. */
  readonly searches: AccountSearchCall[];
  /** Per-row detail GETs. The bulk fetch exists so this stays empty. */
  readonly detailGets: string[];
  /** Single-user writes the page attempted, whether or not they were aborted. */
  readonly writes: AccountWriteCall[];
  /** Account-API requests the browser could not complete — a CORS rejection lands here. */
  readonly failures: Array<{ url: string; reason: string }>;
  /** Resolve once at least `count` searches have completed. */
  waitForSearches(count: number, timeout?: number): Promise<void>;
  /** The permissions array the API most recently reported for a username. */
  permissionsFor(username: string): string[] | undefined;
  /** The account-API user id (the principal's `external_source_id`) for a username. */
  userIdFor(username: string): string | undefined;
}

/**
 * Record every account-API call the page makes. Must be attached BEFORE navigating.
 *
 * Reading response bodies from a listener is why this exists as an observer rather than a
 * `waitForResponse` in each test: the bulk search fires during page load, before a test can
 * reasonably await it, and the call-count cases need the *count* of calls, not just the first one.
 */
export function observeAccountApi(page: Page): AccountApiObserver {
  const searches: AccountSearchCall[] = [];
  const detailGets: string[] = [];
  const writes: AccountWriteCall[] = [];
  const failures: Array<{ url: string; reason: string }> = [];

  page.on('request', async (request) => {
    if (!isSingleUserWrite(request.url(), request.method())) return;

    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }

    const authorization = await request.headerValue('authorization').catch(() => null);
    writes.push({ url: request.url(), body, bearerToken: authorization?.replace(/^Bearer /, '') ?? undefined });
  });

  page.on('requestfailed', (request) => {
    if (!ACCOUNT_API_USER.test(request.url())) return;
    // An aborted write is the safety rail doing its job, not an account-API failure.
    if (isSingleUserWrite(request.url(), request.method())) return;
    failures.push({ url: request.url(), reason: request.failure()?.errorText ?? 'unknown' });
  });

  page.on('response', async (response) => {
    const request = response.request();
    const segment = accountUserSegment(response.url());
    if (segment === null) return;

    if (request.method() === 'GET' && !NON_WRITE_USER_PATHS.has(segment)) {
      detailGets.push(response.url());
      return;
    }

    if (request.method() !== 'POST' || segment !== 'search') return;

    let requestBody: unknown;
    try {
      requestBody = request.postDataJSON();
    } catch {
      requestBody = request.postData();
    }

    let entries: AccountSearchEntry[] = [];
    try {
      const json = (await response.json()) as { body?: AccountSearchEntry[] };
      entries = json?.body ?? [];
    } catch {
      // Non-JSON or an error body — the status assertion is what will report it.
    }

    const authorization = await request.headerValue('authorization');

    searches.push({
      url: response.url(),
      requestedIds: (requestBody as { by?: { ids?: string[] } } | undefined)?.by?.ids,
      requestBody,
      hasBearerToken: !!authorization?.startsWith('Bearer '),
      bearerToken: authorization?.replace(/^Bearer /, ''),
      status: response.status(),
      allowOrigin: await response.headerValue('access-control-allow-origin'),
      entries,
    });
  });

  return {
    searches,
    detailGets,
    writes,
    failures,
    async waitForSearches(count: number, timeout = E2E_TIMEOUTS.TABLE_DATA): Promise<void> {
      await expect
        .poll(() => searches.length, {
          message: `Expected at least ${count} completed POST .../users/search call(s)`,
          timeout,
        })
        .toBeGreaterThanOrEqual(count);
    },
    permissionsFor(username: string): string[] | undefined {
      for (let i = searches.length - 1; i >= 0; i--) {
        const entry = searches[i].entries.find((e) => e.user?.username === username);
        if (entry?.permissions) return entry.permissions;
      }
      return undefined;
    },
    userIdFor(username: string): string | undefined {
      for (let i = searches.length - 1; i >= 0; i--) {
        const id = searches[i].entries.find((e) => e.user?.username === username)?.user?.id;
        if (id != null) return String(id);
      }
      return undefined;
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Flag assertion
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Asserts `platform.rbac.common-auth-model` is on for the org under test.
 *
 * The column, the org-admin switch and the status switch are all gated on this flag. With
 * it off the column simply never renders, which is indistinguishable from the column being
 * broken — hence asserting the flag first, so the failure names the real cause.
 */
export async function expectCommonAuthModelEnabled(getCapture: () => FlagCapture): Promise<void> {
  await expectFlagEnabled(getCapture, COMMON_AUTH_MODEL_FLAG, 'src/capabilities/useCommonAuthModel.ts');
}

// ═══════════════════════════════════════════════════════════════════════════
// Locators
// ═══════════════════════════════════════════════════════════════════════════

export class SupportCasesColumn {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  get header(): Locator {
    return this.page.getByRole('columnheader', { name: MANAGE_SUPPORT_CASES_COLUMN, exact: true });
  }

  /**
   * Safety rail 2 — one username, exact accessible name, never a regex.
   *
   * Matching on `aria-label` rather than a role keeps this correct whether PatternFly
   * renders the Switch input as `checkbox` or `switch`.
   */
  toggleFor(username: string): Locator {
    return this.page.getByLabel(toggleAccessibleName(username), { exact: true });
  }

  /**
   * The clickable surface of a row's toggle. Use this to CLICK; use `toggleFor` to ASSERT.
   *
   * PatternFly's Switch renders the real `<input>` visually hidden beneath a decorative
   * `<span class="pf-v6-c-switch__toggle">`:
   *
   *     <label class="pf-v6-c-switch" for={id}>
   *       <input id={id} role="switch" aria-label="Toggle manage support cases for …">
   *       <span class="pf-v6-c-switch__toggle">            ← covers the input
   *     </label>
   *
   * So clicking the input never lands. Playwright reports "element is visible, enabled and
   * stable" and then retries until timeout against "<span> intercepts pointer events" — a
   * failure that looks like a broken toggle but is purely a targeting mistake. The `<label>`
   * is what a real user clicks and what actually flips the input.
   *
   * Still pinned to one username: the id is set deliberately by `SupportCasesToggle`, so
   * safety rail 2 holds exactly as it does for `toggleFor`.
   */
  toggleControlFor(username: string): Locator {
    return this.page.locator(`label[for="support-cases-toggle-${username}"]`);
  }

  /**
   * Flip a row's toggle.
   *
   * The explicit timeout matters: callers arm a `page.waitForResponse` before clicking, and
   * without a bound here a stuck click lets the response promise reject first — reporting a
   * missing API call when the real fault was that the click never landed. Failing on the
   * click surfaces the actionability log instead.
   */
  async clickToggle(username: string): Promise<void> {
    await expect(this.toggleFor(username)).toBeEnabled({ timeout: E2E_TIMEOUTS.BUTTON_STATE });
    await this.toggleControlFor(username).click({ timeout: E2E_TIMEOUTS.ELEMENT_VISIBLE });
  }

  /** The per-row spinner shown while the bulk permissions fetch is in flight. */
  spinnerFor(username: string): Locator {
    return this.page.getByLabel(`Loading support cases permission for ${username}`, { exact: true });
  }

  /** Wait until a row's toggle has resolved out of its loading state. */
  async waitForToggle(username: string, timeout = E2E_TIMEOUTS.TABLE_DATA): Promise<void> {
    await expect(this.spinnerFor(username)).toHaveCount(0, { timeout });
    await expect(this.toggleFor(username)).toBeVisible({ timeout });
  }
}
