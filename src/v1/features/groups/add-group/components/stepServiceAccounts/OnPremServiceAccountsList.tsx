import React, { Fragment, useEffect, useMemo } from 'react';
import { useIntl } from 'react-intl';

import { TableView, useTableState } from '@redhat-cloud-services/frontend-components/TableView';
import type { CellRendererMap, ColumnConfigMap } from '@redhat-cloud-services/frontend-components/TableView';
import { useOnPremServiceAccountsQuery } from '../../../../../../shared/data/queries/serviceAccounts';
import messages from '../../../../../../Messages';
import { PER_PAGE_OPTIONS } from '../../../../../../shared/helpers/pagination';

/**
 * A row of the on-prem service-account picker. Mini knows service accounts only by
 * username, so the row carries no SSO fields: `membershipId` is what the group
 * add-members call takes and `label` is what the picker shows.
 */
export interface ServiceAccountPickerRow {
  uuid: string;
  membershipId: string;
  label: string;
}

interface OnPremServiceAccountsListProps {
  initialSelectedServiceAccounts: ServiceAccountPickerRow[];
  onSelect: (selectedServiceAccounts: ServiceAccountPickerRow[]) => void;
}

const columns = ['username'] as const;

export const OnPremServiceAccountsList = ({ initialSelectedServiceAccounts, onSelect }: OnPremServiceAccountsListProps) => {
  const intl = useIntl();

  const columnConfig: ColumnConfigMap<typeof columns> = useMemo(() => ({ username: { label: intl.formatMessage(messages.username) } }), [intl]);

  const tableState = useTableState<typeof columns, ServiceAccountPickerRow>({
    columns,
    initialPerPage: 20,
    perPageOptions: PER_PAGE_OPTIONS.map((opt) => opt.value),
    getRowId: (row) => row.uuid,
    initialSelectedRows: initialSelectedServiceAccounts,
  });

  const page = Math.floor(tableState.apiParams.offset / tableState.apiParams.limit) + 1;
  const { data, isLoading, error } = useOnPremServiceAccountsQuery({ page, perPage: tableState.apiParams.limit });

  const rows: ServiceAccountPickerRow[] = useMemo(
    () => (data?.data ?? []).map(({ username }) => ({ uuid: username, membershipId: username, label: username })),
    [data],
  );

  useEffect(() => {
    onSelect(tableState.selectedRows);
  }, [tableState.selectedRows, onSelect]);

  const cellRenderers: CellRendererMap<typeof columns, ServiceAccountPickerRow> = useMemo(() => ({ username: (row) => row.label }), []);

  return (
    <div className="rbac-service-accounts-list">
      <TableView<typeof columns, ServiceAccountPickerRow>
        columns={columns}
        columnConfig={columnConfig}
        data={isLoading ? undefined : rows}
        // Mini returns the filtered total, so pages use the exact size.
        totalCount={data?.count ?? 0}
        error={error}
        getRowId={(row) => row.uuid}
        cellRenderers={cellRenderers}
        selectable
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
        ouiaId="group-add-service-accounts"
        {...tableState}
      />
    </div>
  );
};
