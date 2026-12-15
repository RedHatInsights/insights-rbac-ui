import { useCallback, useMemo } from 'react';
import { useRolesAccess } from '../../../hooks/useRbacAccess';

export interface RolePermissions {
  edit: boolean;
  delete: boolean;
}

interface Role {
  id?: string;
  org_id?: string | null;
}

/**
 * Per-role permission check — mirrors how the RBAC API actually authorizes
 * role writes. Combines two checks:
 *
 * 1. **Tenant-scoped Kessel check** (`rbac_roles_write` on the org) — does the
 *    user have write permission for roles at all?
 * 2. **`org_id` guard** — is this a user-created role? System/canned roles have
 *    `org_id` as `null` or `undefined` and are never editable/deletable
 *    regardless of tenant permission.
 *
 * `canEdit(roleId) = tenantCanWrite && role.org_id != null`
 *
 * ## Do not check `rbac_roles_write` against a `role` resource
 *
 * It is tempting to ask Kessel "can I write *this* role?" per row. That check
 * can never succeed, and doing it caused RHCLOUD-49526 (every checkbox and
 * kebab menu vanished on stage).
 *
 * In the RBAC Kessel schema a `rbac/role:<id>` object is the *granting* side of
 * a role binding — the `t_rbac_roles_write` relations on it describe what that
 * role grants to its subjects. It is not a protected object you check
 * `rbac_roles_write` against, so a check against an arbitrary custom role's
 * UUID returns `allowed: false` for everyone.
 *
 * The API agrees: `RoleV2KesselAccessPermission` (insights-rbac,
 * `rbac/management/permissions/role_v2_access.py`) declares
 * `RESOURCE_TYPE = "tenant"` and authorizes create/update/bulk_destroy with
 * `rbac_roles_write` on the tenant. System roles are rejected separately by a
 * `RoleV2.Types.CUSTOM` check in the view — which is what the `org_id` guard
 * below mirrors on the client.
 */
export function useRolePermissions(roles: Role[]) {
  const { canUpdate, canDelete: canDeleteTenant, isLoading } = useRolesAccess();

  const userCreatedIds = useMemo(() => new Set(roles.filter((r) => r.id && r.org_id != null).map((r) => r.id!)), [roles]);

  const permissionsFor = useCallback(
    (roleId: string): RolePermissions => ({
      edit: canUpdate && userCreatedIds.has(roleId),
      delete: canDeleteTenant && userCreatedIds.has(roleId),
    }),
    [canUpdate, canDeleteTenant, userCreatedIds],
  );

  const canEdit = useCallback((roleId: string): boolean => canUpdate && userCreatedIds.has(roleId), [canUpdate, userCreatedIds]);
  const canDelete = useCallback((roleId: string): boolean => canDeleteTenant && userCreatedIds.has(roleId), [canDeleteTenant, userCreatedIds]);
  const canWriteAny = canUpdate && userCreatedIds.size > 0;

  return { permissionsFor, canEdit, canDelete, canWriteAny, isLoading };
}
