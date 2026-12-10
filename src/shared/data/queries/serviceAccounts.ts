import { useQuery } from '@tanstack/react-query';
import { type ServiceAccount, fetchServiceAccounts } from '../api/serviceAccounts';
import { useAppServices } from '../../contexts/ServiceContext';

// ============================================================================
// Query Keys Factory
// ============================================================================

export const serviceAccountsKeys = {
  all: ['serviceAccounts'] as const,
  lists: () => [...serviceAccountsKeys.all, 'list'] as const,
  list: (params: { page?: number; perPage?: number; onPremServiceAccounts?: boolean }) => [...serviceAccountsKeys.lists(), params] as const,
};

// ============================================================================
// Query Hooks
// ============================================================================

/**
 * Fetch service accounts from Mini on-prem or the SSO API.
 *
 * Auth token and SSO URL are resolved from useAppServices() (ServiceContext DI).
 *
 * @tag api-v1-external - Uses external SSO API
 */
export function useServiceAccountsQuery(params?: { page?: number; perPage?: number }, options?: { enabled?: boolean }) {
  const { axios, getToken, ssoUrl, onPremServiceAccounts } = useAppServices();
  const { page = 1, perPage = 20 } = params ?? {};

  return useQuery({
    queryKey: serviceAccountsKeys.list({ page, perPage, onPremServiceAccounts }),
    queryFn: async (): Promise<ServiceAccount[]> => {
      if (onPremServiceAccounts) {
        const { data } = await axios.get<{ data: Array<{ username: string }> }>('/api/rbac/v1/principals/', {
          params: { type: 'service-account', limit: Math.min(perPage + 1, 1000), offset: (page - 1) * perPage },
        });
        return data.data.map(({ username }) => ({ id: username, clientId: '', name: username }));
      }
      const token = await getToken();
      if (!token) {
        throw new Error('Token is required to fetch service accounts');
      }
      return fetchServiceAccounts({ axios, page, perPage, token, ssoUrl });
    },
    enabled: (options?.enabled ?? true) && (onPremServiceAccounts || !!ssoUrl),
  });
}

// Re-export types
export type { ServiceAccount };
