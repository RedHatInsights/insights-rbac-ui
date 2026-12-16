import { useQuery } from '@tanstack/react-query';
import { type ServiceAccount, fetchServiceAccounts } from '../api/serviceAccounts';
import { useAppServices } from '../../contexts/ServiceContext';

// ============================================================================
// Query Keys Factory
// ============================================================================

export const serviceAccountsKeys = {
  all: ['serviceAccounts'] as const,
  lists: () => [...serviceAccountsKeys.all, 'list'] as const,
  list: (params: { page?: number; perPage?: number }) => [...serviceAccountsKeys.lists(), params] as const,
};

// ============================================================================
// Query Hooks
// ============================================================================

/**
 * Fetch service accounts from the SSO API.
 *
 * Auth token and SSO URL are resolved from useAppServices() (ServiceContext DI).
 *
 * @tag api-v1-external - Uses external SSO API
 */
export function useServiceAccountsQuery(params?: { page?: number; perPage?: number }, options?: { enabled?: boolean }) {
  const { axios, getToken, ssoUrl } = useAppServices();
  const { page = 1, perPage = 20 } = params ?? {};

  return useQuery({
    queryKey: serviceAccountsKeys.list({ page, perPage }),
    queryFn: async () => {
      const token = await getToken();
      if (!token) {
        throw new Error('Token is required to fetch service accounts');
      }
      return fetchServiceAccounts({ axios, page, perPage, token, ssoUrl });
    },
    enabled: (options?.enabled ?? true) && !!ssoUrl,
  });
}

/**
 * Fetch one page of on-prem service accounts from Mini (rbac-mini).
 *
 * Mini lists them as principals of type `service-account` and returns the
 * total in `meta.count`, so pages use the exact size.
 *
 * @tag api-v1-onprem - Uses the rbac-mini principals API
 */
/** An on-prem service account as Mini lists it: a principal of type `service-account`, known by username. */
export interface OnPremServiceAccount {
  username: string;
}

export function useOnPremServiceAccountsQuery(params: { page: number; perPage: number }, options?: { enabled?: boolean }) {
  const { axios } = useAppServices();
  const { page, perPage } = params;

  return useQuery({
    queryKey: [...serviceAccountsKeys.lists(), 'onprem', { page, perPage }] as const,
    queryFn: async (): Promise<{ data: OnPremServiceAccount[]; count: number }> => {
      const { data } = await axios.get<{ data: OnPremServiceAccount[]; meta?: { count?: number } }>('/api/rbac/v1/principals/', {
        params: { type: 'service-account', limit: perPage, offset: (page - 1) * perPage },
      });
      return {
        data: data.data.map(({ username }) => ({ username })),
        count: data.meta?.count ?? (page - 1) * perPage + data.data.length,
      };
    },
    enabled: options?.enabled ?? true,
  });
}

// Re-export types
export type { ServiceAccount };
