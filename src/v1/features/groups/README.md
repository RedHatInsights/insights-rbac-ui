# groups

**API generation:** v1 (`@redhat-cloud-services/rbac-client`)

Full CRUD for groups in the v1 User Access model. A group is a collection of principals (users, service accounts) that can be assigned roles.

## Sub-features

- `add-group/` — wizard for creating a group with optional initial members and roles
- `group/` — detail page for a single group, with tabs:
  - `members/` — add/remove users
  - `member/` — (legacy) single-member view
  - `role/` — add/remove roles assigned to the group
  - `service-account/` — add/remove service accounts
- `components/` — shared presentational components used across the group pages
- `hooks/` — group-specific hooks

## Data

All data fetching uses hooks from `src/data/queries/groups.ts`. See `groupsKeys` for the query key factory. Cache invalidation happens at `groupsKeys.all` after any mutation.

The expanded Members count on on-prem lists both users and service accounts. The group detail tabs provide separate management actions for each type.

On-prem, `?service_account=<username>` limits the list to that account's groups. Name filtering, Edit, and Delete keep the scope; "View all groups" clears it. Only org admins can add or remove service accounts, and the bootstrap group that grants the reporting service accounts (a `system` group in Mini) is read-only. The Create group wizard's service-accounts step uses the same on-prem picker as the group's Add service account dialog (rbac-mini's accounts, by username, no SSO columns or Service Accounts page link); the wizard adds the selected accounts after creating the group, and Review lists them by username. The step is shown only to org admins, because rbac-mini rejects service-account membership changes from anyone else. If adding the accounts fails after the group was created, one warning says so and the group opens on its Service accounts tab to add them again (instead of "Error creating group", which a retry would turn into a duplicate-name error).

## Constraints

- The v1 API types are broken — use the `(api.method as any)` pattern. See [API Client Patterns](../../docs/APIClientPatterns.mdx).
- The v2 equivalent is `src/features/access-management/` — near feature parity. Both islands coexist until v1 is retired. Do not merge them.
- Permission model: `orgAdmin` gates all mutations. `isProd()` disables destructive actions.

## Service access tokens

The Service Accounts selection and detail tables share SAT presentation with `platform.service-accounts.sat` enabled. SSO selection responses identify SATs with `type: 'service_access_token'`; RBAC group-principal responses use `service_account_type: 'service_access_token'` (insights-rbac PR #3524). Missing and unrecognized values retain regular service-account presentation. SATs show a blue Token label and the CIAM-12578 login username (`|service-account-${clientId}`) in the Client ID / Username column. Selection and membership mutations always use the original client ID and `type: 'service-account'`; the UI never creates a second row for the underlying service account or reads credentials. Flag-off preserves existing labels and identifiers.

With the SAT flag enabled, the selection table's Expiration column reads CIAM `expiresAt` in Unix seconds, converts it to milliseconds, and displays the date in UTC. It shows a dash for non-SAT rows or SATs without an expiration. The column is hidden with the flag off.

RBAC group-principal responses do not include CIAM's `serviceAccessTokenId`, so the login username is currently derived from `clientId` for display. This depends on CIAM-12578's naming convention; RBAC must pass through the identifier before the UI can use an API-provided value. The V1 Client ID / Username filter queries RBAC by client ID. A partial `|service-account-` prefix leaves the query unfiltered until a client ID is entered because RBAC has no SAT type filter.

The existing SSO selection API and RBAC membership API remain separate. Type filtering across pages requires a server-side contract and is tracked independently in RHCLOUD-52279.
