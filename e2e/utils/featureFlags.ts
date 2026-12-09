/**
 * Unleash feature-flag observation for E2E tests.
 *
 * The suite has no flag-override mechanism — it resolves flags from the real Unleash
 * instance behind the environment it runs against. When a flag-gated element is missing,
 * three very different causes look identical in the browser:
 *
 *   1. the key the application requests does not exist in Unleash (typo / renamed flag),
 *   2. the key exists but is switched off for this org,
 *   3. the key is on and the feature itself is broken.
 *
 * `captureFeatureFlags` + `expectFlagEnabled` separate (1) and (2) from (3), so a failure
 * names the actual cause instead of pointing at the component.
 */

import { type Page, expect } from '@playwright/test';
import { E2E_TIMEOUTS } from './timeouts';

export type UnleashToggle = { name: string; enabled: boolean };

/** What the page was actually told about flags, including the service failing outright. */
export interface FlagCapture {
  toggles: UnleashToggle[] | null;
  /** Non-OK responses from the flags endpoint — an outage, not a missing flag. */
  failures: Array<{ status: number; url: string }>;
}

/**
 * Captures the toggles Chrome itself fetched from Unleash.
 *
 * Must be called BEFORE navigating. Reading the proxy directly with `page.request` does not
 * work — it answers 401, because the endpoint wants the bearer token and `x-unleash-auth`
 * header that the shell attaches. Observing the shell's own response is both the only thing
 * that works and the more faithful check: it is literally what the application saw.
 */
export function captureFeatureFlags(page: Page): () => FlagCapture {
  let toggles: UnleashToggle[] | null = null;
  const failures: Array<{ status: number; url: string }> = [];

  page.on('response', async (response) => {
    if (!response.url().includes('/api/featureflags/v0') || response.request().method() !== 'GET') return;

    // Record a bad status separately. A failing flags service and a page that never loaded
    // both leave `toggles` null, and they are completely different problems — one is an
    // outage, the other is a broken test. Without this they report identically.
    if (!response.ok()) {
      failures.push({ status: response.status(), url: response.url().split('?')[0] });
      return;
    }

    try {
      const body = (await response.json()) as { toggles?: UnleashToggle[] };
      if (body?.toggles) toggles = body.toggles;
    } catch {
      // Not every response on this path carries a JSON body; keep whatever we already have.
    }
  });

  return () => ({ toggles, failures });
}

/**
 * Asserts a flag is actually enabled in Unleash for the org under test.
 *
 * @param getCapture Getter returned by `captureFeatureFlags`.
 * @param flagName   The exact key the application requests.
 * @param sourceHint Where that key is defined, so a failure says what file to open.
 */
export async function expectFlagEnabled(getCapture: () => FlagCapture, flagName: string, sourceHint: string): Promise<void> {
  // Polled, not read once. `captureFeatureFlags` fills its value from an async listener
  // (it awaits `response.json()`), so a synchronous read can see `null` purely because the
  // body has not finished parsing — reporting "the page never loaded" about a page that
  // loaded fine. That misdirects badly, so wait for the value to actually arrive.
  await expect
    .poll(() => getCapture().toggles !== null || getCapture().failures.length > 0, {
      message: 'Never observed a feature-flag response from Chrome. The page may not have loaded.',
      timeout: E2E_TIMEOUTS.TABLE_DATA,
    })
    .toBe(true);

  const { toggles, failures } = getCapture();

  // Checked before the flag itself: when the flags service is down, EVERY flag-gated
  // feature silently evaluates false. Blaming the one flag under test would send someone
  // to Unleash to look at a toggle that is configured perfectly.
  expect(
    failures,
    `The feature-flag service returned ${failures.map((f) => f.status).join(', ')} — Chrome could not fetch ANY flags, ` +
      `so every flag-gated feature is off regardless of how it is configured in Unleash. This is an environment ` +
      `outage, not a problem with "${flagName}".`,
  ).toEqual([]);

  const toggle = toggles?.find((t) => t.name === flagName);

  expect(
    toggle,
    `"${flagName}" does not exist in Unleash for this org. ` +
      `If the application requests a name Unleash does not have, the flag library returns false ` +
      `and the gated UI silently never renders — check ${sourceHint}.`,
  ).toBeDefined();

  expect(toggle?.enabled, `"${flagName}" exists in Unleash but is DISABLED for this org, so the gated UI cannot render.`).toBe(true);
}
