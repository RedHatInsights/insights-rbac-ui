import { useAppServices } from '../shared/contexts/ServiceContext';
import { useFlag } from '@unleash/proxy-client-react';

export function useServiceAccountsFlag(): boolean {
  const enabled = useFlag('platform.rbac.group-service-accounts.stable');
  return !!useAppServices().onPremServiceAccounts || enabled;
}

export function useServiceAccessTokens(): boolean {
  return useFlag('platform.service-accounts.sat');
}
