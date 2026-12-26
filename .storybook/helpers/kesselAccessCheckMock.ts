/**
 * Local override of `@project-kessel/react-kessel-access-check` Storybook mock.
 *
 * The hub's built-in mock (`hcc-storybook-hub <=0.4.1`) checks
 * `relation === 'rbac_roles_write'` for role resources.  After RHCLOUD-53889
 * the production code sends `relation: 'write'` for per-role Kessel checks
 * (the Kessel schema uses `read`/`write` on individual role resources, while
 * `rbac_roles_write` is the tenant-level relation).  This local mock accepts
 * **both** relation names so the Storybook journeys that set `writableRoleIds`
 * keep working.
 *
 * The fallback path (no `writableRoleIds`) also normalises: a `write` relation
 * is mapped to `rbac_roles_write` in the tenant permissions map.
 *
 * Wired via `extraAliases` in `.storybook/main.ts`.  Remove this file once
 * `hcc-storybook-hub` ships a version that recognises the `write` relation on
 * role resources.
 */

import { Fragment, useRef } from 'react';
import { jsx } from 'react/jsx-runtime';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { useMockState } from '@redhat-cloud-services/hcc-storybook-hub';

/* ------------------------------------------------------------------ */
/* Helpers (copied from hub and extended)                              */
/* ------------------------------------------------------------------ */

type TenantPerms = Record<string, boolean>;
type WsPerms = Record<string, string[]>;

function checkTenantPermission(relation: string, tenantPerms: TenantPerms): boolean {
  return tenantPerms[relation] ?? false;
}

const rbGranularKey: Record<string, string> = {
  role_binding_view: 'role_binding_view',
  role_binding_grant: 'role_binding_grant',
  role_binding_revoke: 'role_binding_revoke',
};

const wsFallbackMap: Record<string, string> = {
  rbac_workspace_view: 'view',
  rbac_workspace_edit: 'edit',
  rbac_workspace_create: 'create',
  rbac_workspace_delete: 'delete',
  rbac_workspace_move: 'move',
  role_binding_view: 'view',
  role_binding_grant: 'create',
  role_binding_revoke: 'delete',
  view: 'view',
  edit: 'edit',
  create: 'create',
  delete: 'delete',
  move: 'move',
};

function checkWorkspacePermission(relation: string, resourceId: string, wsPerms: WsPerms): boolean {
  const granular = rbGranularKey[relation];
  if (granular) {
    const granularIds = wsPerms[granular];
    if (granularIds !== undefined) {
      return granularIds.includes('*') || granularIds.includes(resourceId);
    }
  }
  const fallback = wsFallbackMap[relation];
  if (!fallback) return false;
  const ids = wsPerms[fallback] ?? [];
  return ids.includes('*') || ids.includes(resourceId);
}

/* ------------------------------------------------------------------ */
/* Relation normalisation for role resources                           */
/* ------------------------------------------------------------------ */

/** Accept both the per-role relation (`write`) and the legacy tenant-level name. */
function isRoleWriteRelation(relation: string): boolean {
  return relation === 'write' || relation === 'rbac_roles_write';
}

function isRoleReadRelation(relation: string): boolean {
  return relation === 'read' || relation === 'rbac_roles_read';
}

/* ------------------------------------------------------------------ */
/* Mock hook                                                           */
/* ------------------------------------------------------------------ */

interface Resource {
  id: string;
  type: string;
  relation?: string;
  [key: string]: unknown;
}

type SingleParams = { relation: string; resource: Resource };
type BulkParams = { relation?: string; resources: Resource[] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const useSelfAccessCheck = (params: SingleParams | BulkParams): any => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mock = useMockState() as any;
  const mockRef = useRef(mock);
  mockRef.current = mock;

  const resolvePermission = (relation: string, resource: Resource): boolean => {
    if (resource.type === 'tenant') {
      return checkTenantPermission(relation, mockRef.current.tenantPermissions);
    }

    if (resource.type === 'role') {
      const { writableRoleIds } = mockRef.current;
      if (writableRoleIds !== undefined) {
        // Per-role allowlist: accept both `write` and `rbac_roles_write`
        return isRoleWriteRelation(relation) && writableRoleIds.includes(resource.id);
      }
      // Fallback: tenant-level check.  Normalise `write` → `rbac_roles_write`
      // and `read` → `rbac_roles_read` so the lookup hits the right key.
      let mappedRelation = relation;
      if (isRoleWriteRelation(relation)) mappedRelation = 'rbac_roles_write';
      else if (isRoleReadRelation(relation)) mappedRelation = 'rbac_roles_read';
      return checkTenantPermission(mappedRelation, mockRef.current.tenantPermissions);
    }

    return checkWorkspacePermission(relation, resource.id, mockRef.current.workspacePermissions);
  };

  if ('resource' in params && !('resources' in params)) {
    const { relation, resource } = params as SingleParams;
    const allowed = resolvePermission(relation, resource);
    return { data: { resource, allowed }, loading: false };
  }

  const { resources: rawResources } = params as BulkParams;
  const topRelation = 'relation' in params ? (params as BulkParams).relation : undefined;
  const data = rawResources.map((resource) => {
    const relation = resource.relation ?? topRelation ?? '';
    const allowed = resolvePermission(relation, resource);
    return { resource, allowed, relation };
  });
  return { data, loading: false };
};

export const AccessCheck = {
  Provider: ({ children }: { children: React.ReactNode }) => jsx(Fragment, { children }),
};
