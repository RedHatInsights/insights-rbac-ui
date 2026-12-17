# users

**API generation:** v1 (`@redhat-cloud-services/rbac-client`)

User management in the v1 User Access model. Lists organization principals and provides admin actions: activate/deactivate, invite, toggle org admin status, toggle manage support cases permission. The v2 equivalent is `src/features/access-management/users-and-user-groups/users/` — near feature parity. Both coexist until v1 is retired. Do not merge them.

## Sub-features

- `add-user-to-group/` — modal for adding an existing user to a group
- `invite-users/` — modal for inviting new users via email
- `components/` — shared presentational components (user rows, status badges)
- `EditUserEmailModal.tsx` — dialog for correcting an existing user's email address from the user details view (`User.tsx`)
- **User export banner** (`UserExportBanner` from `src/shared/components/`) — temporary informational banner directing org admins to the legacy user list for CSV export. Visible only to org admins and hidden in ITLess / FedRAMP environments (the legacy portal is unavailable there). Remove this sub-feature once export is available on the console Users page.

## Data

Fetching uses `useUsersQuery` from `src/shared/data/queries/users.ts`. Mutations:
- `useChangeUserStatusMutation` — activate/deactivate
- `useInviteUsersMutation` — invite by email
- `useUpdateUserOrgAdminMutation` — toggle org admin flag
- `useToggleManageSupportCasesMutation` — toggle `portal_manage_cases` permission (shared)
- `useUpdateUserEmailMutation` — correct an existing user's email address via the IT Account API (shared)
- `useAccountUsersPermissionsQuery` — bulk-fetch portal permissions for the whole page in one request (shared)
- `useAccountUserDetailQuery` — read a single user's cached portal permissions from the IT Account API (shared)

On-prem User Access includes active users and service accounts by default. Select one Type to restrict the list, or clear the Type filter to see both. The Type selection is kept in the URL and restored on reload.

## Constraints

- v1 API types are broken — use `(api.method as any)`. See [API Client Patterns](../../docs/APIClientPatterns.mdx).
- Permission model: `orgAdmin` gates all mutations. With common-auth-model enabled, the org admin column is a PatternFly Switch (disabled when the viewer is not an org admin or the target user is inactive). Without the flag, the column shows Yes/No icons.
- The invite flow uses a different base URL derived from `fetchEnvBaseUrl()`. Do not hardcode `/api/rbac/v1/` for this endpoint — the URL resolves to an empty prefix in test environments.
- `accountId` type varies by action: some endpoints use `org_id` (number), others use `internal.account_id` (string). Preserve the original source per action — do not standardize.
- **Manage Support Cases column**: Visible only when `isCommonAuthModel && orgAdmin && !isITLess`. The toggle state is the presence/absence of `portal_manage_cases` in each user's `permissions` array. Permissions for the **whole page** are fetched in a **single** `POST /account/v1/accounts/{org_id}/users/search` (body `{ by: { ids: [...] } }`) via the shared `useSupportCasesPermissions(users, { enabled })` hook — not one GET per row, which would hit the account API rate limit. `useSupportCasesPermissions` is the single entry point for this orchestration: any page rendering `SupportCasesToggle` must call it with the same visibility gate, or the toggle silently disables itself (no seeded cache entry). That bulk query seeds the per-user cache `SupportCasesToggle` reads (cache-only) and the toggle mutation writes. Toggling is a read-modify-write: it adds/removes `portal_manage_cases` from the array and `POST`s the result back to `.../users/{user_id}`. The POST body contains only the `permissions` array — not the full user object (sending other fields like `id`/`username`/`roles` is rejected with a 400). `accounts/{X}` is `org_id` from the JWT (not `account_id`). The account API is not available in ITLess/FedRAMP environments — column is hidden.
- **Editable email in user details** (`User.tsx` + `EditUserEmailModal.tsx`): org admins can correct a user's email address from the details view. The email is shown as a prominent labeled field with a pencil affordance, gated behind `orgAdmin && isCommonAuthModel && !isITLess` and the presence of the principal's `external_source_id` (the account API user id). Saving is a `POST /account/v1/accounts/{org_id}/users/{user_id}` carrying **only** the `email` field — like the support-cases toggle, including other user fields (id/username/roles) is rejected with 400 "Failed to read request". On success the mutation patches the cached principals list so the detail view reflects the new address immediately; it does **not** invalidate/refetch, because email propagation from the account API to the RBAC principals backend is eventually consistent and an immediate refetch can return the stale address. The account API is unavailable in ITLess/FedRAMP — the affordance is hidden there. The adjacent user-list changes (moving the secondary toggles into an expandable row, email-header tooltip) from the UX exchange are tracked separately and not part of this feature.
- **Manage Support Cases at invite time** (`src/shared/components/invite-users/invite-users-modal-common-auth.tsx`): the common-auth invite modal exposes a "Manage support cases" checkbox, hidden in ITLess/FedRAMP (`!isITLess`). It is a shipped field, independent of the advanced-permissions flag (unlike the still-stubbed Download/Subscriptions fields). The permission is granted in a **single call** — `useInviteUsersMutation` adds `portal_manage_cases` to the `permissions` **string array** in the invite POST body (e.g. `{ emails, localeCode, roles?, permissions: ['portal_manage_cases'] }`). The IT Account API models portal permissions as a flat array of permission-code strings, the same shape the GET/update-details endpoints use; sending them as top-level boolean fields (`portal_manage_cases: true`) is rejected with 400 "Failed to read request". There is no follow-up POST or polling. The plain `InviteUsersModal.tsx` (ITLess-only) has no such checkbox.
