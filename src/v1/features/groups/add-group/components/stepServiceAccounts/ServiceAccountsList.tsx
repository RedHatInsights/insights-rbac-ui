import { useServiceAccessTokens } from '../../../../../../capabilities/useServiceAccountsFlag';
import { ServiceAccountName } from '../../../../../../shared/components/service-account-name/ServiceAccountName';
import { formatServiceAccountExpirationDate, getServiceAccountIdentifier } from '../../../../../../shared/utilities/serviceAccount';
import React, { Fragment, useEffect, useMemo } from 'react';
import { useIntl } from 'react-intl';
import DateFormat from '@redhat-cloud-services/frontend-components/DateFormat';

import { TableView, useTableState } from '@redhat-cloud-services/frontend-components/TableView';
import type { CellRendererMap, ColumnConfigMap } from '@redhat-cloud-services/frontend-components/TableView';
import { useOnPremServiceAccountsQuery, useServiceAccountsQuery } from '../../../../../../shared/data/queries/serviceAccounts';
import { useAppServices } from '../../../../../../shared/contexts/ServiceContext';
import type { ServiceAccount as ApiServiceAccount } from '../../../../../../shared/data/api/serviceAccounts';
import { getDateFormat } from '../../../../../../shared/helpers/stringUtilities';
import messages from '../../../../../../Messages';
import { PER_PAGE_OPTIONS } from '../../../../../../shared/helpers/pagination';

// Extended ServiceAccount with uuid for row ID and selection
export type ServiceAccount = ApiServiceAccount & {
  uuid: string;
  assignedToSelectedGroup?: boolean;
};

interface ServiceAccountsListProps {
  initialSelectedServiceAccounts: ServiceAccount[];
  onSelect: (selectedServiceAccounts: ServiceAccount[]) => void;
  groupId?: string;
}

// Column definitions
const baseColumns = ['name', 'description', 'clientId', 'owner', 'timeCreated'] as const;
const satColumns = [...baseColumns, 'expiration'] as const;

export const ServiceAccountsList: React.FunctionComponent<ServiceAccountsListProps> = ({ initialSelectedServiceAccounts, onSelect }) => {
  const intl = useIntl();
  const satEnabled = useServiceAccessTokens();
  const columns = satEnabled ? satColumns : baseColumns;

  // Column configuration
  const columnConfig: ColumnConfigMap<typeof columns> = useMemo(
    () => ({
      name: { label: intl.formatMessage(messages.name) },
      description: { label: intl.formatMessage(messages.description) },
      clientId: { label: intl.formatMessage(satEnabled ? messages.clientIdOrUsername : messages.clientId) },
      owner: { label: intl.formatMessage(messages.owner) },
      timeCreated: { label: intl.formatMessage(messages.timeCreated) },
      expiration: { label: intl.formatMessage(messages.expiration) },
    }),
    [intl, satEnabled],
  );

  // useTableState for all state management
  const tableState = useTableState<typeof columns, ServiceAccount>({
    columns,
    initialPerPage: 20,
    perPageOptions: PER_PAGE_OPTIONS.map((opt) => opt.value),
    getRowId: (sa) => sa.uuid,
    initialSelectedRows: initialSelectedServiceAccounts,
    isRowSelectable: (sa) => !sa.assignedToSelectedGroup,
  });

  // Convert offset/limit to page/perPage for the API
  const page = Math.floor(tableState.apiParams.offset / tableState.apiParams.limit) + 1;
  const perPage = tableState.apiParams.limit;

  // Fetch service accounts via React Query: SSO in SaaS, Mini on-prem
  const { onPremServiceAccounts } = useAppServices();
  const saasQuery = useServiceAccountsQuery({ page, perPage }, { enabled: !onPremServiceAccounts });
  const onPremQuery = useOnPremServiceAccountsQuery({ page, perPage }, { enabled: !!onPremServiceAccounts });
  const serviceAccountsData = onPremServiceAccounts ? onPremQuery.data?.data : saasQuery.data;
  const { isLoading, error } = onPremServiceAccounts ? onPremQuery : saasQuery;

  // Map API response to add uuid field for row identification
  const serviceAccounts: ServiceAccount[] = useMemo(() => {
    return (serviceAccountsData ?? []).map((sa) => ({
      ...sa,
      uuid: sa.id || sa.clientId,
    }));
  }, [serviceAccountsData]);

  // Mini returns the total; the SSO API does not, so estimate from a full page there
  const totalCount = onPremServiceAccounts
    ? (onPremQuery.data?.count ?? 0)
    : serviceAccounts.length === perPage
      ? (page + 1) * perPage
      : (page - 1) * perPage + serviceAccounts.length;

  // Propagate selection changes to parent
  useEffect(() => {
    onSelect(tableState.selectedRows);
  }, [tableState.selectedRows, onSelect]);

  // Cell renderers
  const cellRenderers: CellRendererMap<typeof columns, ServiceAccount> = useMemo(
    () => ({
      name: (sa) => <ServiceAccountName name={sa.name} serviceAccountType={sa.type} satEnabled={satEnabled} />,
      description: (sa) => sa.description || '—',
      clientId: (sa) => getServiceAccountIdentifier(sa.clientId, sa.type, satEnabled),
      owner: (sa) => sa.createdBy,
      timeCreated: (sa) => {
        if (sa.createdAt == null) return '—';
        // createdAt is already in milliseconds (normalized in API layer)
        const dateStr = new Date(sa.createdAt).toISOString();
        return <DateFormat date={dateStr} type={getDateFormat(dateStr)} />;
      },
      expiration: (sa) => {
        if (sa.type !== 'service_access_token' || sa.expiresAt == null) return '—';
        return formatServiceAccountExpirationDate(sa.expiresAt, intl.locale);
      },
    }),
    [satEnabled, intl.locale],
  );

  const ouiaId = 'group-add-service-accounts';

  return (
    <div className="rbac-service-accounts-list">
      <TableView<typeof columns, ServiceAccount>
        columns={columns}
        columnConfig={columnConfig}
        data={isLoading ? undefined : serviceAccounts}
        totalCount={totalCount}
        error={error}
        getRowId={(sa) => sa.uuid}
        cellRenderers={cellRenderers}
        selectable
        isRowSelectable={(sa) => !sa.assignedToSelectedGroup}
        emptyStateNoData={
          <Fragment>
            <div style={{ textAlign: 'center', padding: '2rem' }}>
              <h4>{intl.formatMessage(messages.noServiceAccountsFound)}</h4>
              <p>{intl.formatMessage(messages.groupServiceAccountEmptyStateBody)}</p>
            </div>
          </Fragment>
        }
        variant="compact"
        ariaLabel="Service accounts list table"
        ouiaId={ouiaId}
        {...tableState}
      />
    </div>
  );
};
