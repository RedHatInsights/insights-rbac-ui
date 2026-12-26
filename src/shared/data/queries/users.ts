import { useMemo } from 'react';
import { type UseQueryResult, useMutation, useQuery } from '@tanstack/react-query';
import { type ListPrincipalsParams, type PrincipalPagination, createUsersApi } from '../api/users';
import { useAppServices } from '../../contexts/ServiceContext';
import type { Environment } from '../../services/types';
import { isITLessProd, isInt, isStage } from '../../../itLessConfig';
import { useMutationQueryClient } from '../utils';
import { type MutationOptions, type QueryOptions } from '../types';
import { useIntl } from 'react-intl';
import messages from '../../../Messages';

// ============================================================================
// Environment URL Helpers
// ============================================================================

interface EnvConfig {
  int: string;
  stage: string;
  prod: string;
}

/**
 * Get the base URL from environment config.
 * Returns empty string if no matching environment - this is the expected behavior in tests.
 */
function getBaseUrl(url: EnvConfig | undefined): string {
  if (!url) return '';
  if (isInt) return url.int;
  if (isStage) return url.stage;
  if (isITLessProd) return url.prod;
  return '';
}

/**
 * Fetch the environment-specific base URL from env.json.
 * Returns empty string if fetch fails (expected in tests).
 */
async function fetchEnvBaseUrl(): Promise<string> {
  try {
    const response = await fetch('/apps/rbac/env.json');
    const jsonData = (await response.json()) as EnvConfig;
    return getBaseUrl(jsonData);
  } catch {
    return '';
  }
}

// ============================================================================
// Response Types
// ============================================================================

/**
 * User type for use in components.
 * Re-export from API layer for consistency.
 */
export { type User } from '../api/users';

/**
 * Users query result - unwrapped and typed.
 */
type PrincipalType = 'user' | 'service-account' | 'all';

export interface UsersQueryResult {
  users: Array<{
    type?: Exclude<PrincipalType, 'all'>;
    username: string;
    email: string;
    first_name?: string;
    last_name?: string;
    is_active?: boolean;
    is_org_admin?: boolean;
    external_source_id?: number | string;
  }>;
  totalCount: number;
}

// ============================================================================
// Query Keys Factory
// ============================================================================

export const usersKeys = {
  all: ['users'] as const,
  lists: () => [...usersKeys.all, 'list'] as const,
  list: (params: ListPrincipalsParams) => [...usersKeys.lists(), params] as const,
  details: () => [...usersKeys.all, 'detail'] as const,
  detail: (username: string) => [...usersKeys.details(), username] as const,
};

// ============================================================================
// Query Hooks
// ============================================================================

export interface UseUsersQueryParams {
  principalType?: PrincipalType;
  limit?: number;
  offset?: number;
  orderBy?: string;
  username?: string;
  email?: string;
  status?: 'enabled' | 'disabled' | 'all';
  adminOnly?: boolean;
  sortOrder?: 'asc' | 'desc';
}

/**
 * Fetch a paginated list of users/principals.
 * Returns unwrapped, typed users array and total count.
 * Uses injected axios from ServiceContext - works in both browser and CLI.
 * For CLI, pass { queryClient } to bypass context.
 */
export function useUsersQuery(params: UseUsersQueryParams = {}, options?: QueryOptions): UseQueryResult<UsersQueryResult> {
  const { axios } = useAppServices();
  const usersApi = createUsersApi(axios);

  return useQuery(
    {
      queryKey: usersKeys.list(params as unknown as ListPrincipalsParams),
      queryFn: async (): Promise<UsersQueryResult> => {
        // Extract sort direction from orderBy prefix (e.g., '-username' -> desc)
        // Fetch users with pagination and filtering
        const sortOrder = params.orderBy?.startsWith('-') ? 'desc' : 'asc';
        const orderByField = params.orderBy?.replace(/^-/, '') as ListPrincipalsParams['orderBy'];

        const response = await usersApi.listPrincipals({
          type: params.principalType,
          limit: params.limit ?? 20,
          offset: params.offset ?? 0,
          orderBy: orderByField,
          usernameOnly: false,
          matchCriteria: 'partial',
          usernames: params.username,
          email: params.email,
          status: params.status,
          adminOnly: params.adminOnly,
          sortOrder: params.sortOrder ?? sortOrder,
        });
        const data = response.data as PrincipalPagination;

        // Transform API response to clean typed structure
        // Use type assertion for fields that might be in the response but not in the strict type
        const users = (data?.data ?? []).map<UsersQueryResult['users'][number]>((principal) => {
          const p = principal as (typeof data.data)[number];
          return {
            username: p.username,
            ...(params.principalType && 'type' in p && (p.type === 'user' || p.type === 'service-account') ? { type: p.type } : {}),
            email: 'email' in p ? (p.email as string) : '',
            first_name: 'first_name' in p ? p.first_name : undefined,
            last_name: 'last_name' in p ? p.last_name : undefined,
            is_active: 'is_active' in p ? p.is_active : undefined,
            is_org_admin: 'is_org_admin' in p ? p.is_org_admin : undefined,
            external_source_id: 'external_source_id' in p ? p.external_source_id : undefined,
          };
        });

        return {
          users,
          totalCount: data?.meta?.count ?? users.length,
        };
      },
      enabled: options?.enabled ?? true,
    },
    options?.queryClient,
  );
}

// ============================================================================
// Helper Functions (for external IT API)
// ============================================================================

/**
 * Get the IT API base URL based on environment.
 */
function getITApiUrl(environment: Environment): string {
  return environment === 'production' ? 'https://api.access.redhat.com' : 'https://api.access.stage.redhat.com';
}

// ============================================================================
// Mutation Hooks
// ============================================================================

interface ChangeUserStatusParams {
  users: Array<{
    id: string | number | undefined;
    username: string;
    is_active: boolean;
  }>;
}

/**
 * Change user status (activate/deactivate).
 * Uses the external IT API (or ITLess RBAC fallback).
 * Auth, environment, and notifications are handled internally.
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useChangeUserStatusMutation(options?: MutationOptions) {
  const queryClient = useMutationQueryClient(options?.queryClient);
  const { notify, getToken, environment, identity, isITLess } = useAppServices();
  const intl = useIntl();

  return useMutation({
    mutationFn: async ({ users }: ChangeUserStatusParams) => {
      const token = await getToken();
      const accountId = identity?.org_id ?? null;

      if (accountId && !isITLess) {
        const responses = await Promise.all(
          users.map((user) => {
            const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/${user.id}/status`;
            return fetch(url, {
              method: 'POST',
              body: JSON.stringify({
                status: user.is_active ? 'enabled' : 'disabled',
              }),
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
            });
          }),
        );
        const failed = responses.find((r) => !r.ok);
        if (failed) throw new Error(`Status change failed: ${failed.status}`);
        return responses;
      }

      // ITLess fallback - use dynamic base URL from env.json
      // In tests, env.json doesn't exist, so baseUrl is empty string -> '/change-users-status'
      const envUrl = await fetchEnvBaseUrl();
      const response = await fetch(`${envUrl}/change-users-status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ users }),
      });
      if (!response.ok) throw new Error(`Status change failed: ${response.status}`);
      return response;
    },
    onMutate: async ({ users: mutatedUsers }) => {
      await queryClient.cancelQueries({ queryKey: usersKeys.lists() });

      const previousQueries = queryClient.getQueriesData<UsersQueryResult>({
        queryKey: usersKeys.lists(),
      });

      const usernameToStatus = new Map(mutatedUsers.map((u) => [u.username, u.is_active]));

      for (const [key, data] of previousQueries) {
        if (!data) continue;
        queryClient.setQueryData(key, {
          ...data,
          users: data.users.map((u) => (usernameToStatus.has(u.username) ? { ...u, is_active: usernameToStatus.get(u.username) } : u)),
        });
      }

      return { previousQueries };
    },
    onSuccess: () => {
      notify('success', intl.formatMessage(messages.editUserSuccessTitle), intl.formatMessage(messages.editUserSuccessDescription));
    },
    onError: (_err, _vars, context) => {
      if (context?.previousQueries) {
        for (const [key, data] of context.previousQueries) {
          queryClient.setQueryData(key, data);
        }
      }
      notify('danger', intl.formatMessage(messages.editUserErrorTitle), intl.formatMessage(messages.editUserErrorDescription));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: usersKeys.all });
    },
  });
}

// ============================================================================
// Update User Org Admin Status Mutation
// ============================================================================

interface UpdateUserOrgAdminParams {
  userId: string;
  isOrgAdmin: boolean;
}

/**
 * Update user's org admin status.
 * Uses external IT API (or ITLess RBAC fallback).
 * Auth, environment, and notifications are handled internally.
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useUpdateUserOrgAdminMutation(options?: MutationOptions) {
  const queryClient = useMutationQueryClient(options?.queryClient);
  const { notify, getToken, environment, identity, isITLess } = useAppServices();
  const intl = useIntl();

  return useMutation({
    mutationFn: async ({ userId, isOrgAdmin }: UpdateUserOrgAdminParams) => {
      const token = await getToken();
      const accountId = identity?.org_id ?? null;

      if (accountId && !isITLess) {
        // External IT API for org admin role management
        const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/${userId}/roles`;
        return fetch(url, {
          method: isOrgAdmin ? 'POST' : 'DELETE',
          body: JSON.stringify({
            role: 'organization_administrator',
          }),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
      }

      // ITLess fallback - use RBAC admin endpoint
      const baseUrl = '/api/rbac/v1/admin';
      return fetch(`${baseUrl}/update-user-roles`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user_id: userId,
          is_org_admin: isOrgAdmin,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: usersKeys.all });
      notify('success', intl.formatMessage(messages.editUserSuccessTitle), intl.formatMessage(messages.editUserSuccessDescription));
    },
    onError: () => {
      notify('danger', intl.formatMessage(messages.editUserErrorTitle), intl.formatMessage(messages.editUserErrorDescription));
    },
  });
}

// ============================================================================
// Invite Users Mutation
// ============================================================================

export interface InviteUsersParams {
  emails: string[];
  isAdmin?: boolean;
  portal_manage_cases?: boolean;
  portal_download?: boolean;
}

/**
 * Invite users via email.
 * Auth, environment, identity, and ITLess flag are resolved from useAppServices().
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useInviteUsersMutation(options?: MutationOptions) {
  const queryClient = useMutationQueryClient(options?.queryClient);
  const { getToken, environment, identity, isITLess } = useAppServices();

  return useMutation({
    mutationFn: async ({ emails, isAdmin, portal_manage_cases, portal_download }: InviteUsersParams) => {
      const token = await getToken();
      if (!token) {
        throw new Error('Auth token is required for invite users mutation.');
      }

      const accountId = identity?.org_id ?? null;

      if (accountId && !isITLess) {
        // The IT Account API models portal permissions as a flat array of permission-code
        // STRINGS (e.g. ["portal_manage_cases"]), the same shape the GET detail / update-details
        // endpoints use. Sending them as top-level boolean fields (portal_manage_cases: true)
        // makes the DTO reject the body with 400 "Failed to read request" — see the matching
        // note on useToggleManageSupportCasesMutation below.
        const permissions = [...(portal_manage_cases ? [PORTAL_MANAGE_CASES] : []), ...(portal_download ? [PORTAL_DOWNLOAD] : [])];

        const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/invite`;
        const response = await fetch(url, {
          method: 'POST',
          body: JSON.stringify({
            emails,
            localeCode: 'en',
            ...(isAdmin && { roles: ['organization_administrator'] }),
            ...(permissions.length > 0 && { permissions }),
          }),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });

        return response;
      }

      // Reaching here in a non-ITLess environment means org_id was unavailable. The fallback
      // below (/user/invite) cannot carry portal permissions, so completing the invite would
      // silently drop the requested grants (manage support cases, etc.) while reporting success.
      // Reject instead, so the modal surfaces the error and stays open rather than misleading.
      if (!isITLess) {
        throw new Error('Cannot invite users: org_id is required for common-auth invitations.');
      }

      const envUrl = await fetchEnvBaseUrl();
      const response = await fetch(`${envUrl}/user/invite`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          emails,
          isAdmin,
        }),
      });

      return response;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: usersKeys.all });
    },
  });
}

// Re-export types (User already exported above)
export type { ListPrincipalsParams, Principal, PrincipalPagination } from '../api/users';

// ============================================================================
// Account User Detail (IT Account API)
// ============================================================================

/**
 * Response from GET /account/v1/accounts/{org_id}/users/{user_id}.
 * Contains the user's portal-level permissions array.
 */
export interface AccountUserDetail {
  id: string;
  username: string;
  roles?: string[];
  permissions: string[];
}

/**
 * The account API wraps user responses (GET detail and the update POST) in a `body`
 * envelope; some mocks return the object unwrapped, so both forms are accepted.
 */
type AccountUserDetailEnvelope = { body?: AccountUserDetail } & Partial<AccountUserDetail>;

/** Response from POST /account/v1/accounts/{org_id}/users/search; each entry pairs a user with its permissions. */
interface AccountUsersSearchResponse {
  body?: Array<{
    user?: { id?: string | number; username?: string; roles?: string[] };
    permissions?: string[];
  }>;
}

/** The portal permission string for managing support cases */
export const PORTAL_MANAGE_CASES = 'portal_manage_cases' as const;

/** The portal permission string for downloading software/updates */
export const PORTAL_DOWNLOAD = 'portal_download' as const;

// Freshness window + read-after-write guard: don't re-seed entries written within this window (ms).
const ACCOUNT_USER_STALE_TIME = 30_000;

export const accountUserKeys = {
  all: ['account-user'] as const,
  details: (orgId: string) => [...accountUserKeys.all, 'detail', orgId] as const,
  detail: (orgId: string, userId: string) => [...accountUserKeys.details(orgId), userId] as const,
  search: (orgId: string, userIds: readonly string[]) => [...accountUserKeys.all, 'search', orgId, userIds] as const,
};

/**
 * Fetch a single user's account detail from the IT Account API.
 * Returns the user's portal permissions array.
 *
 * On list pages the cache is seeded in bulk by `useAccountUsersPermissionsQuery`; pass
 * `{ enabled: false }` to read cache-only and avoid an N+1 of one GET per row.
 *
 * Skipped in ITLess environments (API not available).
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useAccountUserDetailQuery(userId: string | undefined, options?: QueryOptions) {
  const { getToken, environment, identity, isITLess } = useAppServices();
  const orgId = identity?.org_id ?? '';

  return useQuery(
    {
      queryKey: accountUserKeys.detail(orgId, userId ?? ''),
      queryFn: async (): Promise<AccountUserDetail> => {
        const token = await getToken();
        const accountId = identity?.org_id ?? null;

        if (!accountId || !userId) {
          throw new Error('Missing accountId or userId for account user detail query');
        }

        const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/${userId}`;
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });

        if (!response.ok) {
          throw new Error(`Account user detail fetch failed: ${response.status}`);
        }

        // The account API wraps the user object in a `body` envelope; fall back to the
        // raw payload for callers/mocks that return it unwrapped.
        const json = (await response.json()) as AccountUserDetailEnvelope;
        return json.body ?? (json as AccountUserDetail);
      },
      enabled: !isITLess && !!userId && !!identity?.org_id && (options?.enabled ?? true),
      staleTime: ACCOUNT_USER_STALE_TIME,
      // Cap retries so a down endpoint doesn't multiply into retries × rows before erroring.
      retry: 1,
    },
    options?.queryClient,
  );
}

/**
 * Fetch portal permissions for many users in ONE request (vs. an N+1 of one GET per row), seeding
 * each user's detail cache that `SupportCasesToggle` reads. Re-seeds on refetch, but not entries
 * written within ACCOUNT_USER_STALE_TIME (read-after-write guard). Skipped in ITLess.
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useAccountUsersPermissionsQuery(userIds: Array<string | undefined>, options?: QueryOptions) {
  const { getToken, environment, identity, isITLess } = useAppServices();
  const queryClient = useMutationQueryClient(options?.queryClient);
  const orgId = identity?.org_id ?? '';

  // Deduped, sorted ids so the query key is order-insensitive.
  const ids = useMemo(() => Array.from(new Set(userIds.filter((id): id is string => !!id))).sort(), [userIds]);

  return useQuery(
    {
      queryKey: accountUserKeys.search(orgId, ids),
      queryFn: async (): Promise<AccountUserDetail[]> => {
        const token = await getToken();
        const accountId = identity?.org_id ?? null;

        if (!accountId) {
          throw new Error('Missing accountId for account users search query');
        }

        const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/search`;
        const response = await fetch(url, {
          method: 'POST',
          body: JSON.stringify({ by: { ids } }),
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });

        if (!response.ok) {
          throw new Error(`Account users search failed: ${response.status}`);
        }

        const json = (await response.json()) as AccountUsersSearchResponse;
        const summaries = json.body ?? [];
        const details: AccountUserDetail[] = summaries.map((summary) => ({
          id: String(summary.user?.id ?? ''),
          username: summary.user?.username ?? '',
          roles: summary.user?.roles,
          permissions: summary.permissions ?? [],
        }));

        // Seed only returned permissions (Array.isArray guards the omitted shape); skip entries written within the read-after-write window.
        summaries.forEach((summary, i) => {
          const detail = details[i];
          if (!detail.id || !Array.isArray(summary.permissions)) return;

          const key = accountUserKeys.detail(orgId, detail.id);
          const lastWrite = queryClient.getQueryState(key)?.dataUpdatedAt ?? 0;
          if (Date.now() - lastWrite >= ACCOUNT_USER_STALE_TIME) {
            queryClient.setQueryData<AccountUserDetail>(key, detail);
          }
        });

        return details;
      },
      enabled: !isITLess && ids.length > 0 && !!identity?.org_id && (options?.enabled ?? true),
      staleTime: ACCOUNT_USER_STALE_TIME,
      retry: 1,
    },
    options?.queryClient,
  );
}

// ============================================================================
// Toggle Manage Support Cases Permission Mutation
// ============================================================================

interface ToggleManageSupportCasesParams {
  userId: string;
  grant: boolean;
}

/**
 * Toggle the portal_manage_cases permission for a user.
 *
 * The permission state is modeled as the presence/absence of the `portal_manage_cases`
 * string in the user's `permissions` array (there is no boolean field). Toggling is a
 * read-modify-write: take the current permissions array, add or remove the string, and
 * POST the updated account user object back to the same account/v1 endpoint the GET uses.
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useToggleManageSupportCasesMutation(options?: MutationOptions) {
  const queryClient = useMutationQueryClient(options?.queryClient);
  const { notify, getToken, environment, identity, isITLess } = useAppServices();
  const orgId = identity?.org_id ?? '';
  const intl = useIntl();

  return useMutation({
    mutationFn: async ({ userId, grant }: ToggleManageSupportCasesParams) => {
      if (isITLess) {
        throw new Error('Manage support cases is not available in ITLess environments');
      }

      const token = await getToken();
      const accountId = identity?.org_id ?? null;

      if (!accountId) {
        throw new Error('Missing org_id for manage support cases toggle');
      }

      // Build the next permissions array from the cached GET (presence = granted).
      const current = queryClient.getQueryData<AccountUserDetail>(accountUserKeys.detail(orgId, userId));
      const basePermissions = current?.permissions ?? [];
      const permissions = grant ? [...new Set([...basePermissions, PORTAL_MANAGE_CASES])] : basePermissions.filter((p) => p !== PORTAL_MANAGE_CASES);

      // POST to the same account/v1 endpoint as the GET. The update-user-details DTO
      // accepts ONLY the permissions array — including other user fields (id, username,
      // roles) makes the server reject the body with 400 "Failed to read request".
      const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/${userId}`;
      const response = await fetch(url, {
        method: 'POST',
        body: JSON.stringify({ permissions }),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Toggle manage support cases failed: ${response.status}`);
      }

      // The POST echoes the updated user (wrapped in `body`). Use the server's
      // authoritative permissions; fall back to what we sent if the body is empty.
      const json = (await response.json().catch(() => ({}))) as AccountUserDetailEnvelope;
      const updated = json.body ?? (json as Partial<AccountUserDetail>);
      return updated.permissions ?? permissions;
    },
    onMutate: async ({ userId, grant }) => {
      await queryClient.cancelQueries({ queryKey: accountUserKeys.detail(orgId, userId) });

      const previous = queryClient.getQueryData<AccountUserDetail>(accountUserKeys.detail(orgId, userId));

      if (previous) {
        const currentPermissions = previous.permissions ?? [];
        const updatedPermissions = grant
          ? [...new Set([...currentPermissions, PORTAL_MANAGE_CASES])]
          : currentPermissions.filter((p) => p !== PORTAL_MANAGE_CASES);

        queryClient.setQueryData<AccountUserDetail>(accountUserKeys.detail(orgId, userId), {
          ...previous,
          permissions: updatedPermissions,
        });
      }

      return { previous };
    },
    onSuccess: (updatedPermissions, { userId }) => {
      // Reconcile the cache with the server's authoritative permissions from the POST
      // response. We deliberately do NOT invalidate/refetch here: the account API is
      // read-after-write eventually consistent, so an immediate GET can return the
      // pre-update state and flip the toggle back. The query refetches naturally once
      // stale (staleTime) on the next mount/focus.
      queryClient.setQueryData<AccountUserDetail>(accountUserKeys.detail(orgId, userId), (old) =>
        old ? { ...old, permissions: updatedPermissions } : old,
      );
      notify('success', intl.formatMessage(messages.editUserSuccessTitle), intl.formatMessage(messages.editUserSuccessDescription));
    },
    onError: (_err, { userId }, context) => {
      if (context?.previous) {
        queryClient.setQueryData(accountUserKeys.detail(orgId, userId), context.previous);
      }
      notify('danger', intl.formatMessage(messages.editUserErrorTitle), intl.formatMessage(messages.editUserErrorDescription));
    },
  });
}

// ============================================================================
// Update User Email Mutation (IT Account API)
// ============================================================================

interface UpdateUserEmailParams {
  /** The account API user id (the principal's `external_source_id`). */
  userId: string;
  /** The new email address to save. */
  email: string;
  /** Username of the edited principal — used to patch the cached list the detail view reads. */
  username: string;
}

/**
 * Update an existing user's email address via the IT Account API.
 *
 * The write is a `POST /account/v1/accounts/{org_id}/users/{user_id}` carrying ONLY the
 * `email` field. The update-user-details DTO rejects a body that also includes other user
 * fields (id/username/roles) with 400 "Failed to read request" — the same constraint the
 * support-cases toggle works around (see `useToggleManageSupportCasesMutation`).
 *
 * On success the edited email is written into the cached principals list so the detail view
 * reflects it immediately. We deliberately do NOT invalidate/refetch: email propagation from
 * the account API to the RBAC principals backend is eventually consistent, so an immediate
 * refetch can return the stale address. The list refetches naturally once stale.
 *
 * Not available in ITLess/FedRAMP environments (account API absent) — callers must gate the UI.
 *
 * @tag api-v1-external - Uses external IT identity provider API
 */
export function useUpdateUserEmailMutation(options?: MutationOptions) {
  const queryClient = useMutationQueryClient(options?.queryClient);
  const { notify, getToken, environment, identity, isITLess } = useAppServices();
  const intl = useIntl();

  return useMutation({
    mutationFn: async ({ userId, email }: UpdateUserEmailParams): Promise<string> => {
      if (isITLess) {
        throw new Error('Editing a user email is not available in ITLess environments');
      }

      const token = await getToken();
      const accountId = identity?.org_id ?? null;

      if (!accountId) {
        throw new Error('Missing org_id for user email update');
      }

      const url = `${getITApiUrl(environment)}/account/v1/accounts/${accountId}/users/${userId}`;
      const response = await fetch(url, {
        method: 'POST',
        body: JSON.stringify({ email }),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Update user email failed: ${response.status}`);
      }

      // The POST echoes the updated user (wrapped in `body`). Prefer the server's
      // authoritative email; fall back to what we sent if the body is empty.
      const json = (await response.json().catch(() => ({}))) as { body?: { email?: string }; email?: string };
      return json.body?.email ?? json.email ?? email;
    },
    onSuccess: async (savedEmail, { username }) => {
      await queryClient.cancelQueries({
        queryKey: usersKeys.lists(),
        predicate: (query) => {
          const data = query.state.data as UsersQueryResult | undefined;
          return !!data?.users.some((u) => u.username === username);
        },
      });

      const lists = queryClient.getQueriesData<UsersQueryResult>({ queryKey: usersKeys.lists() });
      for (const [key, data] of lists) {
        if (!data) continue;
        queryClient.setQueryData<UsersQueryResult>(key, {
          ...data,
          users: data.users.map((u) => (u.username === username ? { ...u, email: savedEmail } : u)),
        });
      }
      notify('success', intl.formatMessage(messages.editUserSuccessTitle), intl.formatMessage(messages.editUserSuccessDescription));
    },
    onError: () => {
      notify('danger', intl.formatMessage(messages.editUserErrorTitle), intl.formatMessage(messages.editUserErrorDescription));
    },
  });
}
