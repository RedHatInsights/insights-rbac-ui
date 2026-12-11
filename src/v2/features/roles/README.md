# roles

**API generation:** v2 (native V2 roles API)

Roles in the V2 Access Management model. Uses cursor-based pagination, workspace-aware role bindings, and Kessel-based permissions.

## File structure

```
src/v2/features/roles/
├── add-role/                    # AddRoleWizard (V2, uses V2 API)
├── components/                  # RolePermissionsTable, AssignedUserGroupsTable, RolesEmptyState, RoleCreationSuccess
├── edit-role/                   # EditRole page
├── RolesWithWorkspaces.tsx      # V2 roles list page
├── RolesWithWorkspacesDetails.tsx  # Role detail drawer
└── useRolesWithWorkspaces.ts    # V2 roles business logic hook
```

## Data

All fetching uses hooks from `src/v2/data/queries/roles.ts`. See `rolesV2Keys` for the query key factory.

Hooks: `useRolesV2Query`, `useRoleQuery`, `useCreateRoleMutation`, `useBatchDeleteRolesV2Mutation`, etc.

API layer: `src/v2/data/api/roles.ts`

## Permissions

`useRolesAccess` (from `src/v2/hooks/useRbacAccess.ts`) provides tenant-scoped checks: `canCreate`, `canView`, `canList`, `canUpdate`, `canDelete`. These check `rbac_roles_read` / `rbac_roles_write` against the org (tenant) resource in Kessel.

`useRolePermissions` (from `hooks/useRolePermissions.ts`) combines the tenant-scoped write check with a data-level guard using `org_id`:

- `org_id: null` or `undefined` → system/canned role, immutable regardless of tenant permission
- `org_id: string` → user-created role, editable/deletable if `canUpdate`/`canDelete` is true

The `org_id` field is fetched as part of the roles list query (`fields` param includes `org_id`). The `Role` type from `@redhat-cloud-services/rbac-client` (v7+) includes `org_id?: string | null`. The V2 API returns `org_id: null` for system roles (rather than omitting the field), so both `null` and `undefined` are treated as the system-role sentinel.

V2 role permissions use Kessel domain hooks only. Chrome identity (orgAdmin) comes from `useIdentity` (shared).

### Never check `rbac_roles_write` against a `role` resource

Row-level controls must be gated by the **tenant** check plus `org_id` — never by a per-role Kessel check (`{ type: 'role', relation: 'rbac_roles_write' }`). That check can never succeed:

- In the RBAC Kessel schema a `rbac/role:<id>` object is the *granting* side of a role binding. The `t_rbac_roles_write` relations written onto it describe what that role grants to its subjects; it is not a protected object you check `rbac_roles_write` against. A check against an arbitrary custom role's UUID returns `allowed: false` for every user.
- The API agrees. `RoleV2KesselAccessPermission` (insights-rbac, `rbac/management/permissions/role_v2_access.py`) sets `RESOURCE_TYPE = "tenant"` and authorizes `create` / `update` / `bulk_destroy` with `rbac_roles_write` on the tenant. System roles are rejected separately by a `RoleV2.Types.CUSTOM` check in the view — which is exactly what the `org_id` guard mirrors on the client.

This was shipped once (commit `a5af4e98`) and caused **RHCLOUD-49526**: every selection checkbox and kebab menu disappeared from the roles list on stage, while the "Create role" button — which uses the tenant check — stayed visible. Storybook did not catch it because the mock in `@redhat-cloud-services/hcc-storybook-hub` resolves `role`-type checks against the tenant permission set, so the per-role check passed in tests and failed in every real environment.

`RolesWithWorkspaces.stories.tsx` → `RowControlsFollowRoleOwnership` is the regression guard.

## V1 API delegation

Some V2 add-role wizard components (cost resources, inventory groups, permissions) currently delegate to V1 APIs via thin wrappers in `src/v2/data/queries/`. These will be migrated to V2 APIs when available.
