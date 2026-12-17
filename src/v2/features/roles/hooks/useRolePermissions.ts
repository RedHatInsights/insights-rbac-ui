import { useCallback, useMemo } from 'react';
import { useRoleWriteAccess } from '../../../hooks/useRbacAccess';

export interface RolePermissions {
  edit: boolean;
  delete: boolean;
}

interface Role {
  id?: string;
}

/**
 * Per-role permission check.
 *
 * Checks `write` against each role resource directly via Kessel.
 * Uses `write` (not `rbac_roles_write`) because the Kessel schema defines
 * individual role permissions as `read`/`write` due to a circular-reference
 * constraint (see rbac-config rbac.ksl).
 * Canned roles return false from the backend — no frontend org_id guard needed.
 */
export function useRolePermissions(roles: Role[]) {
  const roleIds = useMemo(() => roles.map((r) => r.id).filter((id): id is string => id != null), [roles]);
  const { writableIds, isLoading } = useRoleWriteAccess(roleIds);

  const permissionsFor = useCallback(
    (roleId: string): RolePermissions => ({
      edit: writableIds.has(roleId),
      delete: writableIds.has(roleId),
    }),
    [writableIds],
  );

  const canEdit = useCallback((roleId: string): boolean => writableIds.has(roleId), [writableIds]);
  const canDelete = useCallback((roleId: string): boolean => writableIds.has(roleId), [writableIds]);
  const canWriteAny = writableIds.size > 0;

  return { permissionsFor, canEdit, canDelete, canWriteAny, isLoading };
}
