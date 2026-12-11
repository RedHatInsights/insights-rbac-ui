import { useServiceAccessTokens } from '../../../../../capabilities/useServiceAccountsFlag';
import { ServiceAccountName } from '../../../../../shared/components/service-account-name/ServiceAccountName';
import { getServiceAccountIdentifier } from '../../../../../shared/utilities/serviceAccount';
import React, { useMemo } from 'react';
import type { IntlShape } from 'react-intl';
import DateFormat from '@redhat-cloud-services/frontend-components/DateFormat';

import type { CellRendererMap, ColumnConfigMap, FilterConfig } from '@redhat-cloud-services/frontend-components/TableView';
import messages from '../../../../../Messages';
import type { ServiceAccount } from './types';
import { getDateFormat } from '../../../../../shared/helpers/stringUtilities';

export const columns = ['name', 'clientId', 'owner', 'timeCreated'] as const;

export type ColumnId = (typeof columns)[number];

interface UseGroupServiceAccountsTableConfigOptions {
  intl: IntlShape;
  onPremServiceAccounts?: boolean;
}

interface UseGroupServiceAccountsTableConfigReturn {
  columnConfig: ColumnConfigMap<typeof columns>;
  cellRenderers: CellRendererMap<typeof columns, ServiceAccount>;
  filterConfig: FilterConfig[];
}

export function useGroupServiceAccountsTableConfig({
  intl,
  onPremServiceAccounts,
}: UseGroupServiceAccountsTableConfigOptions): UseGroupServiceAccountsTableConfigReturn {
  const satEnabled = useServiceAccessTokens();
  const columnConfig: ColumnConfigMap<typeof columns> = useMemo(
    () => ({
      name: { label: intl.formatMessage(messages.name) },
      clientId: { label: intl.formatMessage(satEnabled ? messages.clientIdOrUsername : messages.clientId) },
      owner: { label: intl.formatMessage(messages.owner) },
      timeCreated: { label: intl.formatMessage(messages.timeCreated) },
    }),
    [intl, satEnabled],
  );

  // Cell renderers are pure functions with no reactive dependencies - no memoization needed
  const cellRenderers: CellRendererMap<typeof columns, ServiceAccount> = {
    name: (account) => <ServiceAccountName name={account.name || '—'} serviceAccountType={account.service_account_type} satEnabled={satEnabled} />,
    clientId: (account) => getServiceAccountIdentifier(account.clientId, account.service_account_type, satEnabled) || '—',
    owner: (account) => account.owner || '—',
    timeCreated: (account) => {
      // Use nullish check to handle valid epoch timestamp (0)
      if (account.time_created == null) return '—';
      // time_created is already in milliseconds (normalized in query layer)
      const dateStr = new Date(account.time_created).toISOString();
      return <DateFormat date={dateStr} type={getDateFormat(dateStr)} />;
    },
  };

  const filterConfig: FilterConfig[] = useMemo(() => {
    const clientIdLabel = intl.formatMessage(satEnabled ? messages.clientIdOrUsername : messages.clientId);
    const nameLabel = intl.formatMessage(messages.name);
    const filters: FilterConfig[] = [
      {
        type: 'text',
        id: 'clientId',
        label: clientIdLabel,
        placeholder: `Filter by ${clientIdLabel.toLowerCase()}`,
      },
      {
        type: 'text',
        id: 'name',
        label: nameLabel,
        placeholder: `Filter by ${nameLabel.toLowerCase()}`,
      },
    ];
    return onPremServiceAccounts ? filters.filter(({ id }) => id === 'name') : filters;
  }, [intl, onPremServiceAccounts, satEnabled]);

  return {
    columnConfig,
    cellRenderers,
    filterConfig,
  };
}
