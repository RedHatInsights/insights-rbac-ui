/**
 * Shared workspace-name character validation (RHCLOUD-48846).
 *
 * The API rejects names containing anything other than letters, numbers, spaces, hyphens and
 * underscores. Without a matching front-end check the wizard lets the name through every step
 * and the request fails at submit with a generic `400`, giving the user no idea which field
 * was at fault.
 *
 * Kept in one place so the create wizard and the edit modal cannot drift apart — two copies of
 * this rule is how it would silently diverge from the backend again.
 *
 * ─── Mirrors insights-rbac ──────────────────────────────────────────────────────
 *   rbac/management/workspace/serializer.py
 *     WORKSPACE_NAME_REGEX = re.compile(r"^[\w\s-]+$")
 *     "Workspace name may only contain letters, numbers, spaces, hyphens, and underscores."
 *
 * Python's `\w` is Unicode-aware, so it accepts accented letters and non-Latin scripts. The
 * naive JavaScript equivalent `[a-zA-Z0-9_]` would be *stricter* than the API and reject names
 * it would happily store — hence the Unicode property escapes below.
 *
 * The backend also grandfathers existing names, skipping validation when the name is unchanged
 * on update. Callers editing an existing workspace must do the same; see
 * {@link isUnchangedWorkspaceName}.
 */

import type { IntlShape } from 'react-intl';
import messages from '../../../Messages';

/**
 * Unicode-aware equivalent of the backend's `^[\w\s-]+$`.
 *
 * - `\p{L}` letters in any script, so "Münich" and "東京" pass as they do server-side
 * - `\p{N}` numbers
 * - `_`, `\s`, `-` underscore, whitespace, hyphen
 */
export const WORKSPACE_NAME_PATTERN = /^[\p{L}\p{N}_\s-]+$/u;

/** True when the name contains only characters the API accepts. */
export function isValidWorkspaceName(value: string): boolean {
  return WORKSPACE_NAME_PATTERN.test(value);
}

/**
 * True when a name is unchanged from what the workspace already has.
 *
 * The backend grandfathers these — a workspace created before the rule existed can still be
 * saved as long as its name is not being edited. Without this, such a workspace becomes
 * impossible to update at all, which is worse than the bug this validator fixes.
 */
export function isUnchangedWorkspaceName(value: string, originalName: string | undefined): boolean {
  return originalName !== undefined && value === originalName;
}

/**
 * data-driven-forms validator. Returns an error string, or `undefined` when the value passes.
 *
 * Empty values return `undefined`: the REQUIRED validator owns that case, and reporting both
 * would show two errors for one empty field.
 *
 * @param originalName - The workspace's current name when editing. Omit when creating.
 */
export function workspaceNameCharacterValidator(intl: IntlShape, originalName?: string) {
  return (value: string): string | undefined => {
    if (!value) {
      return undefined;
    }

    if (isUnchangedWorkspaceName(value, originalName)) {
      return undefined;
    }

    return isValidWorkspaceName(value) ? undefined : intl.formatMessage(messages.workspaceNameInvalidCharacters);
  };
}
