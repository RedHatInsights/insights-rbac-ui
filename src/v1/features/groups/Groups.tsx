import useUserData from '../../hooks/useUserData';
/**
 * Groups Page
 *
 * Displays a list of groups using the TableView component.
 * All table state (pagination, sorting, filtering, selection, expansion)
 * is managed by useTableState with URL synchronization.
 *
 * Data fetching is handled by React Query. Mutations automatically
 * invalidate the cache, so no manual refresh is needed.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useSearchParams } from 'react-router-dom';
import { useIntl } from 'react-intl';

// PatternFly imports
import { Button } from '@patternfly/react-core/dist/dynamic/components/Button';

// Red Hat components
import Section from '@redhat-cloud-services/frontend-components/Section';
import { usePlatformTracking } from '../../../shared/hooks/usePlatformTracking';

// Internal components
import { PageLayout } from '../../../shared/components/layout/PageLayout';
import { TableView, useTableState } from '@redhat-cloud-services/frontend-components/TableView';
import { ActionDropdown } from '../../../shared/components/ActionDropdown';
import { GroupsEmptyState, OnPremPrincipalNoGroupsEmptyState } from './components/GroupsEmptyState';
import { AppLink } from '../../../shared/components/navigation/AppLink';
import { useAppServices } from '../../../shared/contexts/ServiceContext';

// Hooks
import useAppNavigate from '../../../shared/hooks/useAppNavigate';
import {
  type CompoundColumnId,
  type SortableColumnId,
  columns,
  compoundColumns,
  sortableColumns,
  useGroupsTableConfig,
} from './useGroupsTableConfig';

// React Query
import { useAdminGroupQuery, useGroupsQuery } from '../../../shared/data/queries/groups';

// Helpers and utilities
import { getBackRoute } from '../../../shared/helpers/navigation';
import messages from '../../../Messages';
import pathnames from '../../utilities/pathnames';
import type { Group } from './types';

// =============================================================================
// Groups Component
// =============================================================================

// Groups whose name, roles or existence the API protects: the default groups,
// and system groups such as Mini's reporting bootstrap group (upstream
// protect_special_groups refuses UPDATE and DELETE on them).
const isProtectedGroup = (group: Group) => Boolean(group.platform_default || group.admin_default || group.system);

export const Groups: React.FC = () => {
  const intl = useIntl();
  const navigate = useAppNavigate();
  const { onPremServiceAccounts } = useAppServices();
  const [searchParams] = useSearchParams();
  const serviceAccount = onPremServiceAccounts ? searchParams.get('service_account') || undefined : undefined;
  const { trackNavigation } = usePlatformTracking();

  // Permissions
  const { orgAdmin, userAccessAdministrator } = useUserData();
  const isAdmin = orgAdmin || userAccessAdministrator;

  // Local state for route management
  const [removeGroupsList, setRemoveGroupsList] = useState<Group[]>([]);

  // Extract table configuration using hook
  const { columnConfig, cellRenderers, expansionRenderers, filterConfig, isCellExpandable } = useGroupsTableConfig({
    intl,
  });

  // Use the table state hook - handles pagination, sort, filters, selection, expansion with URL sync
  const tableState = useTableState<typeof columns, Group, SortableColumnId, CompoundColumnId>({
    columns,
    sortableColumns,
    compoundColumns,
    initialSort: { column: 'name', direction: 'asc' },
    initialPerPage: isAdmin ? 20 : 10,
    getRowId: (group) => group.uuid,
    isRowSelectable: (group) => !isProtectedGroup(group),
    syncWithUrl: true,
  });

  // The table treats every unknown URL parameter as a filter, so a Name change
  // or "clear all" would drop the on-prem account scope. Keep it until the user
  // leaves through "View all groups".
  const scopedTableState = useMemo(
    () =>
      serviceAccount
        ? {
            ...tableState,
            onFiltersChange: (newFilters: typeof tableState.filters) =>
              tableState.onFiltersChange({ ...newFilters, service_account: serviceAccount }),
            clearAllFilters: () => tableState.onFiltersChange({ service_account: serviceAccount }),
          }
        : tableState,
    [serviceAccount, tableState],
  );
  const scopeSearch = serviceAccount ? `?${new URLSearchParams({ service_account: serviceAccount })}` : '';

  // Fetch groups via React Query
  const nameFilter = typeof tableState.filters.name === 'string' ? tableState.filters.name : '';
  const { data: groupsData, isLoading } = useGroupsQuery({
    limit: tableState.apiParams.limit,
    offset: tableState.apiParams.offset,
    orderBy: tableState.apiParams.orderBy,
    name: nameFilter || undefined,
    serviceAccount,
  });

  // Fetch admin group for merging
  const { data: adminGroup } = useAdminGroupQuery({ enabled: !serviceAccount });

  // Fetch system default group
  const { data: systemGroupData } = useGroupsQuery({ platformDefault: true, limit: 1 }, { enabled: !serviceAccount });
  const systemGroup = systemGroupData?.data?.[0];

  // Merge default groups with regular groups
  // Map API GroupOut to local Group type (ensure boolean fields are not undefined)
  const groups = useMemo(() => {
    type ApiGroup = NonNullable<NonNullable<typeof groupsData>['data']>[number];

    const mapToGroup = (g: ApiGroup): Group => ({
      ...g,
      uuid: g.uuid,
      name: g.name,
      description: g.description,
      platform_default: g.platform_default ?? false,
      system: g.system ?? false,
      admin_default: g.admin_default ?? false,
      principalCount: g.principalCount,
      roleCount: g.roleCount,
    });

    const regularGroups: Group[] = (groupsData?.data ?? []).map(mapToGroup);
    if (serviceAccount) return regularGroups;
    const merged: Group[] = [...regularGroups];

    // Add admin group if it matches the filter (or no filter)
    if (adminGroup && (!nameFilter || adminGroup.name.toLowerCase().includes(nameFilter.toLowerCase()))) {
      if (!merged.find((g) => g.uuid === adminGroup.uuid)) {
        merged.unshift(mapToGroup(adminGroup as ApiGroup));
      }
    }

    // Add system group if it matches the filter (or no filter)
    if (systemGroup && (!nameFilter || systemGroup.name.toLowerCase().includes(nameFilter.toLowerCase()))) {
      if (!merged.find((g) => g.uuid === systemGroup.uuid)) {
        merged.unshift(mapToGroup(systemGroup as ApiGroup));
      }
    }

    return merged;
  }, [groupsData?.data, adminGroup, systemGroup, nameFilter, serviceAccount]);

  // Total count from query response
  const totalCount = groupsData?.meta?.count ?? 0;

  // Transform data for display (default groups show "All" for member count)
  const data = useMemo(
    () =>
      groups.map((group: Group) =>
        group.platform_default || group.admin_default ? { ...group, principalCount: `All${group.admin_default ? ' org admins' : ''}` } : group,
      ),
    [groups],
  );

  // Computed values for route management
  const removingAllRows = totalCount === removeGroupsList.length;
  const filters = { name: tableState.filters.name || '', ...(serviceAccount ? { service_account: serviceAccount } : {}) };

  // Chrome nav on mount
  useEffect(() => {
    trackNavigation('groups', true);
  }, [trackNavigation]);

  // =============================================================================
  // Action Handlers
  // =============================================================================

  const handleEdit = useCallback(
    (groupId: string) => {
      navigate({ pathname: pathnames['edit-group'].link(groupId), search: scopeSearch });
    },
    [navigate, scopeSearch],
  );

  const handleDelete = useCallback(
    (groupsToDelete: Group[]) => {
      setRemoveGroupsList(groupsToDelete);
      const groupIds = groupsToDelete.map(({ uuid }) => uuid);
      navigate({ pathname: pathnames['remove-group'].link(groupIds.join(',')), search: scopeSearch });
      tableState.clearSelection();
    },
    [navigate, tableState, scopeSearch],
  );

  // =============================================================================
  // Toolbar Content
  // =============================================================================

  const toolbarActions = isAdmin ? (
    <AppLink to={pathnames['add-group'].link()}>
      <Button ouiaId="create-group-button" variant="primary">
        {intl.formatMessage(messages.createGroup)}
      </Button>
    </AppLink>
  ) : undefined;

  // The scoped view is about one account's memberships: a bulk Delete there
  // would affect every member of the selected groups, so it offers none.
  const bulkActions =
    isAdmin && !serviceAccount && tableState.selectedRows.length > 0 ? (
      <ActionDropdown
        ariaLabel="bulk actions"
        ouiaId="groups-bulk-actions"
        items={[
          {
            key: 'edit',
            label: intl.formatMessage(messages.edit),
            onClick: () => handleEdit(tableState.selectedRows[0].uuid),
            isDisabled: tableState.selectedRows.length !== 1,
          },
          {
            key: 'delete',
            label: intl.formatMessage(messages.delete),
            onClick: () => handleDelete(tableState.selectedRows),
          },
        ]}
      />
    ) : undefined;

  // =============================================================================
  // Render
  // =============================================================================

  return (
    <PageLayout
      title={
        serviceAccount
          ? {
              title: intl.formatMessage(messages.onPremPrincipalGroups, { username: serviceAccount }),
              description: (
                // The table reads URL filters only on mount; clear its stored scope so a
                // later filter change cannot write service_account back to the URL. A
                // modified or non-primary click opens another tab: keep this one scoped.
                <AppLink
                  to={pathnames.groups.link()}
                  onClick={(event) => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    tableState.clearAllFilters();
                  }}
                >
                  {intl.formatMessage(messages.onPremViewAllGroups)}
                </AppLink>
              ),
            }
          : { title: intl.formatMessage(messages.groups) }
      }
    >
      <Section type="content" id="tab-groups">
        <TableView<typeof columns, Group, SortableColumnId, CompoundColumnId>
          // Columns
          columns={columns}
          columnConfig={columnConfig}
          sortableColumns={sortableColumns}
          // Data
          data={isLoading ? undefined : data}
          totalCount={totalCount}
          getRowId={(group) => group.uuid}
          // Renderers
          cellRenderers={cellRenderers}
          expansionRenderers={expansionRenderers}
          // Selection
          selectable={isAdmin && !serviceAccount}
          isRowSelectable={(group) => !isProtectedGroup(group)}
          // Expansion - components fetch their own data via React Query
          isCellExpandable={isCellExpandable}
          // Row actions
          renderActions={
            isAdmin
              ? (group) =>
                  isProtectedGroup(group) ? null : (
                    <ActionDropdown
                      ariaLabel={`${group.name} actions`}
                      ouiaId={`group-${group.uuid}-actions`}
                      items={
                        // Deleting a group affects every member, so the account-scoped view
                        // sends admins to the group's Service accounts tab instead.
                        serviceAccount
                          ? [
                              { key: 'edit', label: intl.formatMessage(messages.edit), onClick: () => handleEdit(group.uuid) },
                              {
                                key: 'manage-service-accounts',
                                label: intl.formatMessage(messages.onPremManageGroupServiceAccounts),
                                onClick: () => navigate(pathnames['group-detail-service-accounts'].link(group.uuid)),
                              },
                            ]
                          : [
                              { key: 'edit', label: intl.formatMessage(messages.edit), onClick: () => handleEdit(group.uuid) },
                              { key: 'delete', label: intl.formatMessage(messages.delete), onClick: () => handleDelete([group]) },
                            ]
                      }
                    />
                  )
              : undefined
          }
          // Filtering
          filterConfig={filterConfig}
          // Toolbar
          toolbarActions={toolbarActions}
          bulkActions={bulkActions}
          // Empty states
          emptyStateNoData={
            serviceAccount ? (
              <OnPremPrincipalNoGroupsEmptyState />
            ) : (
              <GroupsEmptyState
                hasActiveFilters={false}
                titleText={`Configure ${intl.formatMessage(messages.groups).toLowerCase()}`}
                isAdmin={isAdmin}
              />
            )
          }
          emptyStateNoResults={
            // Clearing filters keeps the account scope, so without a Name search an
            // empty list means the account belongs to no groups.
            serviceAccount && !nameFilter ? (
              <OnPremPrincipalNoGroupsEmptyState />
            ) : (
              <GroupsEmptyState
                hasActiveFilters={true}
                titleText={`Configure ${intl.formatMessage(messages.groups).toLowerCase()}`}
                isAdmin={isAdmin}
              />
            )
          }
          // Config
          variant="default"
          ouiaId="groups-table"
          ariaLabel={intl.formatMessage(messages.groups)}
          // Spread all state from hook
          {...scopedTableState}
        />

        <Suspense fallback={<div>Loading...</div>}>
          <Outlet
            context={{
              pagination: { limit: tableState.apiParams.limit, offset: tableState.apiParams.offset },
              filters,
              [pathnames['add-group'].path]: {
                orderBy: tableState.apiParams.orderBy,
                // Mutations invalidate cache automatically, no postMethod needed
              },
              [pathnames['edit-group'].path]: {
                cancelRoute: getBackRoute(pathnames['groups'].link(), tableState.apiParams, filters),
                submitRoute: getBackRoute(pathnames['groups'].link(), { ...tableState.apiParams, offset: 0 }, filters),
                // Mutations invalidate cache automatically, no postMethod needed
              },
              [pathnames['remove-group'].path]: {
                cancelRoute: getBackRoute(pathnames['groups'].link(), tableState.apiParams, filters),
                submitRoute: getBackRoute(
                  pathnames['groups'].link(),
                  { ...tableState.apiParams, offset: 0 },
                  removingAllRows ? (serviceAccount ? { service_account: serviceAccount } : {}) : filters,
                ),
                // Mutations invalidate cache automatically, no postMethod needed
              },
            }}
          />
        </Suspense>
      </Section>
    </PageLayout>
  );
};

export default Groups;
