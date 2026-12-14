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

`useRolePermissions` (from `hooks/useRolePermissions.ts`) performs per-role write checks via `useRoleWriteAccess`, which checks the `write` relation (not `rbac_roles_write`) against each individual role resource in Kessel. The Kessel schema defines individual role permissions as `read`/`write` due to a circular-reference constraint in the schema (see rbac-config rbac.ksl). Canned/system roles return `allowed: false` from the backend — no frontend guard is needed.

The `org_id` field is fetched as part of the roles list query (`fields` param includes `org_id`). The `Role` type from `@redhat-cloud-services/rbac-client` (v7+) includes `org_id?: string | null`. The V2 API returns `org_id: null` for system roles (rather than omitting the field), so both `null` and `undefined` are treated as the system-role sentinel.

V2 role permissions use Kessel domain hooks only. Chrome identity (orgAdmin) comes from `useIdentity` (shared).

## V1 API delegation

Some V2 add-role wizard components (cost resources, inventory groups, permissions) currently delegate to V1 APIs via thin wrappers in `src/v2/data/queries/`. These will be migrated to V2 APIs when available.
