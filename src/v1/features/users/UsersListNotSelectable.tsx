import React, { Fragment, Suspense, useCallback, useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { DefaultEmptyStateNoData, DefaultEmptyStateNoResults, TableView } from '@redhat-cloud-services/frontend-components/TableView';
import { useTableState } from '@redhat-cloud-services/frontend-components/TableView';
import type { CellRendererMap, ColumnConfigMap, FilterConfig } from '@redhat-cloud-services/frontend-components/TableView';
import paths from '../../utilities/pathnames';
import { defineMessages, useIntl } from 'react-intl';
import messages from '../../../Messages';
import { useCommonAuthModel } from '../../../capabilities/useCommonAuthModel';
import { useFedRAMPMode } from '../../../capabilities/useFedRAMPMode';
import useAppNavigate from '../../../shared/hooks/useAppNavigate';
import useUserData from '../../hooks/useUserData';
import WarningModal from '@patternfly/react-component-groups/dist/dynamic/WarningModal';
import { AppLink } from '../../../shared/components/navigation/AppLink';
import { Button } from '@patternfly/react-core/dist/dynamic/components/Button';
import { ButtonVariant } from '@patternfly/react-core/dist/dynamic/components/Button';
import { Dropdown, DropdownItem, DropdownList } from '@patternfly/react-core/dist/dynamic/components/Dropdown';
import { MenuToggle, MenuToggleElement } from '@patternfly/react-core/dist/dynamic/components/MenuToggle';
import { List } from '@patternfly/react-core/dist/dynamic/components/List';
import { ListItem } from '@patternfly/react-core/dist/dynamic/components/List';
import { Label } from '@patternfly/react-core/dist/dynamic/components/Label';
import CheckIcon from '@patternfly/react-icons/dist/js/icons/check-icon';
import CloseIcon from '@patternfly/react-icons/dist/js/icons/close-icon';
import EllipsisVIcon from '@patternfly/react-icons/dist/js/icons/ellipsis-v-icon';
import { OrgAdminToggle } from './OrgAdminToggle';
import { ActivateToggle } from './components/ActivateToggle';
import { SupportCasesToggle } from '../../../shared/components/SupportCasesToggle';
import pathnames from '../../utilities/pathnames';
import { type UseUsersQueryParams, useChangeUserStatusMutation, useUsersQuery } from '../../../shared/data/queries/users';
import { useSupportCasesPermissions } from '../../../shared/hooks/useSupportCasesPermissions';
import { useAppServices } from '../../../shared/contexts/ServiceContext';

const principalMessages = defineMessages({
  type: { id: 'onprem.principal.type', defaultMessage: 'Type' },
  users: { id: 'onprem.principal.users', defaultMessage: 'Users' },
  user: { id: 'onprem.principal.user', defaultMessage: 'User' },
  serviceAccount: { id: 'onprem.principal.serviceAccount', defaultMessage: 'Service account' },
  serviceAccounts: { id: 'onprem.principal.serviceAccounts', defaultMessage: 'Service accounts' },
});

interface UsersListNotSelectableProps {
  userLinks: boolean;
  usesMetaInURL: boolean;
  props: {
    isSelectable: boolean;
    isCompact: boolean;
  };
}

// User type for this component
interface User {
  id?: string;
  type?: 'user' | 'service-account';
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  is_active?: boolean;
  is_org_admin?: boolean;
  uuid: string;
  external_source_id?: number | string;
}

// Column definitions: base and with support cases
const baseColumns = ['org_admin', 'username', 'email', 'first_name', 'last_name', 'status'] as const;
const columnsWithSupportCases = ['org_admin', 'manage_support_cases', 'username', 'email', 'first_name', 'last_name', 'status'] as const;

type BaseColumns = typeof baseColumns;
type ColumnsWithSupportCases = typeof columnsWithSupportCases;
const onPremColumns = ['org_admin', 'username', 'type', 'email', 'first_name', 'last_name', 'status'] as const;
type AllColumns = BaseColumns | ColumnsWithSupportCases | typeof onPremColumns;

const UsersListNotSelectable: React.FC<UsersListNotSelectableProps> = ({ userLinks, props, usesMetaInURL }) => {
  const intl = useIntl();
  const { onPremServiceAccounts } = useAppServices();
  const { orgAdmin } = useUserData();
  const { isEnabled: isCommonAuthModel } = useCommonAuthModel();
  const isITLess = useFedRAMPMode();
  const userData = useUserData();
  const appNavigate = useAppNavigate();

  const currAccountId = userData.identity?.internal?.account_id;

  const [isActivateModalOpen, setIsActivateModalOpen] = useState(false);
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState(false);

  // Show support cases column only for non-ITLess org admins with common auth model enabled
  const showSupportCases = isCommonAuthModel && orgAdmin && !isITLess;
  const columns = onPremServiceAccounts ? onPremColumns : showSupportCases ? columnsWithSupportCases : baseColumns;

  // Get user ID for row identification
  const getUserId = useCallback((user: User) => user.username, []);

  // Table state management - defined early so we can derive queryParams from it
  const tableState = useTableState<AllColumns, User, 'username'>({
    columns,
    sortableColumns: ['username'] as const,
    getRowId: getUserId,
    initialPerPage: 20,
    perPageOptions: [10, 20, 50, 100],
    initialSort: { column: 'username', direction: 'asc' },
    initialFilters: { status: ['Active'] },
    syncWithUrl: usesMetaInURL,
  });

  const typeFilter = tableState.filters.type;
  const selectedType = Array.isArray(typeFilter) && typeFilter.length === 1 ? typeFilter[0] : undefined;
  const principalType: UseUsersQueryParams['principalType'] = !onPremServiceAccounts
    ? undefined
    : selectedType === 'user' || selectedType === 'service-account'
      ? selectedType
      : 'all';

  // Derived: Query params calculated from tableState (no useState sync needed)
  const queryParams = useMemo(() => {
    const statusFilter = tableState.filters.status as string[] | undefined;

    let status: 'enabled' | 'disabled' | 'all' = 'enabled';
    if (statusFilter?.includes('Active') && statusFilter?.includes('Inactive')) {
      status = 'all';
    } else if (statusFilter?.includes('Inactive')) {
      status = 'disabled';
    } else if (statusFilter?.includes('Active') || !statusFilter || statusFilter.length === 0) {
      status = 'enabled';
    }

    return {
      limit: tableState.apiParams.limit,
      offset: tableState.apiParams.offset,
      orderBy: tableState.apiParams.orderBy,
      username: (tableState.filters.username as string) || undefined,
      email: (tableState.filters.email as string) || undefined,
      status,
      principalType,
    };
  }, [tableState.apiParams, tableState.filters, principalType]);

  // React Query for users data
  const { data: usersData, isLoading } = useUsersQuery(queryParams);
  const users: User[] = useMemo(
    () =>
      (usersData?.users ?? []).map((u) => ({
        ...u,
        uuid: u.username,
        email: u.email || '',
        first_name: u.first_name,
        last_name: u.last_name,
        is_active: u.is_active,
        is_org_admin: u.is_org_admin,
        external_source_id: u.external_source_id,
      })),
    [usersData],
  );
  const totalCount = usersData?.totalCount ?? 0;

  // Bulk-fetch support-cases permissions for every row in one request (avoids a per-row N+1).
  const { isLoading: isSupportCasesLoading } = useSupportCasesPermissions(users, { enabled: showSupportCases });

  // React Query mutation for changing user status
  const changeUserStatusMutation = useChangeUserStatusMutation();

  const handleToggle = useCallback(
    async (isActive: boolean, updatedUser: User) => {
      if (changeUserStatusMutation.isPending) return;
      await changeUserStatusMutation.mutateAsync({
        users: [{ id: updatedUser.external_source_id, username: updatedUser.username, is_active: isActive }],
      });
    },
    [changeUserStatusMutation],
  );

  // Column configuration
  const columnConfig: ColumnConfigMap<AllColumns> = useMemo(
    () => ({
      org_admin: { label: intl.formatMessage(messages.orgAdministrator), headerModifier: 'wrap' },
      manage_support_cases: { label: intl.formatMessage(messages.manageSupportCases), headerModifier: 'wrap' },
      username: { label: intl.formatMessage(messages.username), sortable: true, headerModifier: 'wrap' },
      type: { label: intl.formatMessage(principalMessages.type), headerModifier: 'wrap' },
      email: { label: intl.formatMessage(messages.email), headerModifier: 'wrap' },
      first_name: { label: intl.formatMessage(messages.firstName), headerModifier: 'wrap' },
      last_name: { label: intl.formatMessage(messages.lastName), headerModifier: 'wrap' },
      status: { label: intl.formatMessage(messages.status), headerModifier: 'wrap' },
    }),
    [intl],
  );

  // Cell renderers
  const cellRenderers: CellRendererMap<AllColumns, User> = useMemo(
    () => ({
      org_admin: (user) => {
        if (user.type === 'service-account') return '—';
        if (isCommonAuthModel) {
          const userId = typeof user.external_source_id === 'string' ? Number(user.external_source_id) : user.external_source_id;
          return (
            <OrgAdminToggle
              key={`toggle-${user.username}`}
              isOrgAdmin={user.is_org_admin ?? false}
              username={user.username}
              intl={intl}
              userId={userId}
              isActive={user.is_active ?? true}
              fetchData={() => {
                /* React Query will refetch via cache invalidation */
              }}
            />
          );
        }
        return user.is_org_admin ? (
          <Fragment>
            <CheckIcon key="yes-icon" className="pf-v6-u-mr-sm" />
            <span key="yes">{intl.formatMessage(messages.yes)}</span>
          </Fragment>
        ) : (
          <Fragment>
            <CloseIcon key="no-icon" className="pf-v6-u-mr-sm" />
            <span key="no">{intl.formatMessage(messages.no)}</span>
          </Fragment>
        );
      },
      manage_support_cases: (user) => {
        const userId = user.external_source_id != null ? String(user.external_source_id) : undefined;
        return (
          <SupportCasesToggle
            key={`support-cases-${user.username}`}
            userId={userId}
            username={user.username}
            isDisabled={!orgAdmin}
            isActive={user.is_active ?? true}
            isPermissionsLoading={isSupportCasesLoading}
          />
        );
      },
      username: (user) => {
        if (user.type === 'service-account') {
          if (!userLinks) return user.username;
          const search = new URLSearchParams({ service_account: user.username });
          return <AppLink to={`${pathnames.groups.link()}?${search}`}>{user.username}</AppLink>;
        }
        return userLinks ? <AppLink to={pathnames['user-detail'].link(user.username)}>{user.username}</AppLink> : user.username;
      },
      type: (user) => intl.formatMessage(user.type === 'service-account' ? principalMessages.serviceAccount : principalMessages.user),
      email: (user) => (user.type === 'service-account' ? '—' : user.email),
      first_name: (user) => (user.type === 'service-account' ? '—' : (user.first_name ?? '')),
      last_name: (user) => (user.type === 'service-account' ? '—' : (user.last_name ?? '')),
      status: (user) => {
        if (isCommonAuthModel && orgAdmin && user.type !== 'service-account') {
          const extId = typeof user.external_source_id === 'string' ? Number(user.external_source_id) : user.external_source_id;
          return (
            <ActivateToggle
              key="active-toggle"
              user={{ ...user, is_active: user.is_active ?? false, external_source_id: extId }}
              onToggle={(isActive) => handleToggle(isActive, user)}
              accountId={currAccountId}
            />
          );
        }
        return (
          <Label key="status" color={user.is_active ? 'green' : 'grey'}>
            {intl.formatMessage(user.is_active ? messages.active : messages.inactive)}
          </Label>
        );
      },
    }),
    [intl, isCommonAuthModel, orgAdmin, userLinks, currAccountId, handleToggle, isSupportCasesLoading],
  );

  // Filter configuration
  const filterConfig: FilterConfig[] = useMemo(
    () => [
      ...(onPremServiceAccounts
        ? [
            {
              type: 'checkbox' as const,
              id: 'type',
              label: intl.formatMessage(principalMessages.type),
              options: [
                { id: 'user', label: intl.formatMessage(principalMessages.users) },
                { id: 'service-account', label: intl.formatMessage(principalMessages.serviceAccounts) },
              ],
            },
          ]
        : []),
      {
        type: 'text',
        id: 'username',
        label: intl.formatMessage(messages.username),
        placeholder: intl.formatMessage(messages.filterByKey, { key: intl.formatMessage(messages.username).toLowerCase() }),
      },
      {
        type: 'text',
        id: 'email',
        label: intl.formatMessage(messages.email),
        placeholder: intl.formatMessage(messages.filterByKey, { key: intl.formatMessage(messages.email).toLowerCase() }),
      },
      {
        type: 'checkbox',
        id: 'status',
        label: intl.formatMessage(messages.status),
        options: [
          { id: 'Active', label: intl.formatMessage(messages.active) },
          { id: 'Inactive', label: intl.formatMessage(messages.inactive) },
        ],
      },
    ],
    [intl, onPremServiceAccounts],
  );

  const handleBulkActivation = useCallback(
    async (userStatus: boolean) => {
      if (changeUserStatusMutation.isPending) return;

      await changeUserStatusMutation.mutateAsync({
        users: tableState.selectedRows.map((user) => ({ id: user.external_source_id, username: user.username, is_active: userStatus })),
      });
      tableState.clearSelection();
      userStatus ? setIsActivateModalOpen(false) : setIsDeactivateModalOpen(false);
    },
    [changeUserStatusMutation, tableState],
  );

  // Toolbar buttons
  const toolbarActions = useMemo(() => {
    if (!orgAdmin || !isCommonAuthModel) return null;
    return (
      <>
        <AppLink to={paths['invite-users'].link()} key="invite-users" className="rbac-m-hide-on-sm">
          <Button ouiaId="invite-users-button" variant="primary" aria-label="Invite users">
            {intl.formatMessage(messages.inviteUsers)}
          </Button>
        </AppLink>
      </>
    );
  }, [orgAdmin, isCommonAuthModel, intl]);

  // Kebab menu state for bulk actions
  const [isKebabOpen, setIsKebabOpen] = useState(false);

  // Bulk actions as kebab dropdown menu
  const bulkActions = useMemo(() => {
    if (!orgAdmin || !isCommonAuthModel) return null;
    return (
      <Dropdown
        isOpen={isKebabOpen}
        onSelect={() => setIsKebabOpen(false)}
        onOpenChange={(isOpen) => setIsKebabOpen(isOpen)}
        toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
          <MenuToggle
            ref={toggleRef}
            aria-label="kebab dropdown toggle"
            variant="plain"
            onClick={() => setIsKebabOpen(!isKebabOpen)}
            isExpanded={isKebabOpen}
            isDisabled={tableState.selectedRows.length === 0}
          >
            <EllipsisVIcon />
          </MenuToggle>
        )}
        shouldFocusToggleOnSelect
      >
        <DropdownList>
          <DropdownItem key="activate" onClick={() => setIsActivateModalOpen(true)}>
            {intl.formatMessage(messages.activateUsersButton)}
          </DropdownItem>
          <DropdownItem key="deactivate" onClick={() => setIsDeactivateModalOpen(true)}>
            {intl.formatMessage(messages.deactivateUsersButton)}
          </DropdownItem>
        </DropdownList>
      </Dropdown>
    );
  }, [orgAdmin, isCommonAuthModel, intl, tableState.selectedRows.length, isKebabOpen]);

  return (
    <React.Fragment>
      {isActivateModalOpen && (
        <WarningModal
          ouiaId="toggle-status-modal"
          isOpen={isActivateModalOpen}
          title={intl.formatMessage(messages.activateUsersConfirmationModalTitle)}
          confirmButtonLabel={intl.formatMessage(messages.activateUsersConfirmationButton)}
          confirmButtonVariant={ButtonVariant.danger}
          onClose={() => setIsActivateModalOpen(false)}
          onConfirm={() => handleBulkActivation(true)}
          withCheckbox
          checkboxLabel={intl.formatMessage(messages.activateUsersConfirmationModalCheckboxText)}
        >
          {intl.formatMessage(messages.activateUsersConfirmationModalDescription)}

          <List isPlain isBordered className="pf-u-p-md">
            {tableState.selectedRows.map((user) => (
              <ListItem key={user.username}>{user.username}</ListItem>
            ))}
          </List>
        </WarningModal>
      )}
      {isDeactivateModalOpen && (
        <WarningModal
          ouiaId="toggle-status-modal"
          isOpen={isDeactivateModalOpen}
          title={intl.formatMessage(messages.deactivateUsersConfirmationModalTitle)}
          confirmButtonLabel={intl.formatMessage(messages.deactivateUsersConfirmationButton)}
          confirmButtonVariant={ButtonVariant.danger}
          onClose={() => setIsDeactivateModalOpen(false)}
          onConfirm={() => handleBulkActivation(false)}
          withCheckbox
          checkboxLabel={intl.formatMessage(messages.deactivateUsersConfirmationModalCheckboxText)}
        >
          {intl.formatMessage(messages.deactivateUsersConfirmationModalDescription)}

          <List isPlain isBordered className="pf-u-p-md">
            {tableState.selectedRows.map((user) => (
              <ListItem key={user.username}>{user.username}</ListItem>
            ))}
          </List>
        </WarningModal>
      )}
      <TableView<AllColumns, User, 'username'>
        columns={columns}
        columnConfig={columnConfig}
        sortableColumns={['username'] as const}
        data={isLoading ? undefined : users}
        totalCount={totalCount}
        getRowId={getUserId}
        cellRenderers={cellRenderers}
        filterConfig={filterConfig}
        selectable={isCommonAuthModel && orgAdmin && (!principalType || principalType === 'user')}
        toolbarActions={toolbarActions}
        bulkActions={!principalType || principalType === 'user' ? bulkActions : undefined}
        emptyStateNoData={
          <DefaultEmptyStateNoData
            title={intl.formatMessage(messages.configureItems, { items: intl.formatMessage(messages.users) })}
            body={`${intl.formatMessage(messages.toConfigureUserAccess)} ${intl.formatMessage(messages.createAtLeastOneItem, { item: intl.formatMessage(messages.user) })}`}
          />
        }
        emptyStateNoResults={
          <DefaultEmptyStateNoResults
            title={intl.formatMessage(messages.noMatchingItemsFound, { items: intl.formatMessage(messages.users) })}
            body={`${intl.formatMessage(messages.filterMatchesNoItems, { items: intl.formatMessage(messages.users) })} ${intl.formatMessage(messages.tryChangingFilters)}`}
          />
        }
        variant={props.isCompact ? 'compact' : undefined}
        ouiaId="users-table"
        ariaLabel="users table"
        {...tableState}
      />
      <Suspense>
        <Outlet
          context={{
            fetchData: () => {
              appNavigate(paths['users'].link());
            },
          }}
        />
      </Suspense>
    </React.Fragment>
  );
};

export default UsersListNotSelectable;
