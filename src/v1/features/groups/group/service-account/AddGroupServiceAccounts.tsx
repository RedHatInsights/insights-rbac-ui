import { useAppServices } from '../../../../../shared/contexts/ServiceContext';
import { Alert } from '@patternfly/react-core/dist/dynamic/components/Alert';
import { Button } from '@patternfly/react-core/dist/dynamic/components/Button';
import { Modal } from '@patternfly/react-core/dist/dynamic/deprecated/components/Modal';
import { ModalVariant } from '@patternfly/react-core/dist/dynamic/deprecated/components/Modal';
import { Stack, StackItem } from '@patternfly/react-core/dist/dynamic/layouts/Stack';
import { Content } from '@patternfly/react-core/dist/dynamic/components/Content';
import React, { useState } from 'react';
import { useIntl } from 'react-intl';
import { useParams } from 'react-router-dom';
import { useAddNotification } from '@redhat-cloud-services/frontend-components-notifications/hooks';

import type { ServiceAccount } from '../../add-group/components/stepServiceAccounts/ServiceAccountsList';
import { useAddServiceAccountsToGroupMutation, useGroupQuery, useGroupsQuery } from '../../../../../shared/data/queries/groups';
import messages from '../../../../../Messages';
import { ExternalLink } from '../../../../../shared/components/navigation/ExternalLink';
import { DEFAULT_ACCESS_GROUP_ID } from '../../../../../shared/utilities/constants';
import { ServiceAccountsList } from '../../add-group/components/stepServiceAccounts/ServiceAccountsList';
import { OnPremServiceAccountsList, type ServiceAccountPickerRow } from '../../add-group/components/stepServiceAccounts/OnPremServiceAccountsList';
import { DefaultGroupChangeModal } from '../../components/DefaultGroupChangeModal';
import { getModalContainer } from '../../../../../shared/helpers/modal-container';

interface AddGroupServiceAccountsProps {
  postMethod: () => void;
  isDefault?: boolean;
  isChanged?: boolean;
  onDefaultGroupChanged?: (show: boolean) => void;
  fetchUuid?: string;
  groupName?: string;
}

export interface PaginationProps {
  count?: number;
  limit: number;
  offset: number;
}

const AddGroupServiceAccounts: React.FunctionComponent<AddGroupServiceAccountsProps> = ({
  postMethod,
  isDefault,
  isChanged,
  onDefaultGroupChanged,
  fetchUuid,
  groupName: name,
}) => {
  const intl = useIntl();
  const addNotification = useAddNotification();
  const { onPremServiceAccounts } = useAppServices();
  const { groupId: uuid } = useParams();
  const [selectedAccounts, setSelectedAccounts] = useState<ServiceAccount[]>([]);
  // On-prem rows come from Mini and name the account by username (membershipId).
  const [selectedOnPremAccounts, setSelectedOnPremAccounts] = useState<ServiceAccountPickerRow[]>([]);
  const selectedIds = onPremServiceAccounts ? selectedOnPremAccounts.map((row) => row.membershipId) : selectedAccounts.map((sa) => sa.clientId);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Fetch system group UUID for default access group handling
  const { data: systemGroupData } = useGroupsQuery({ platformDefault: true, limit: 1 });
  const systemGroupUuid = systemGroupData?.data?.[0]?.uuid;

  // Use fetchUuid for default groups, otherwise use route param
  const groupId = isDefault && fetchUuid ? fetchUuid : uuid;

  // Fetch group data if name not provided
  useGroupQuery(groupId ?? '', { enabled: !name && !!groupId });

  // Add service accounts mutation
  const addServiceAccountsMutation = useAddServiceAccountsToGroupMutation();

  const onCancel = () => {
    // The request can't be taken back once it is sent
    if (addServiceAccountsMutation.isPending) {
      return;
    }
    addNotification({
      variant: 'warning',
      title: intl.formatMessage(messages.addingGroupServiceAccountsCancelled),
      description: 'Adding service accounts to group has been cancelled.',
    });
    postMethod();
  };

  const onSubmit = () => {
    // If this is a default group that hasn't been changed yet, show confirmation modal
    if (isDefault && !isChanged) {
      setShowConfirmModal(true);
      return;
    }

    handleAddServiceAccounts();
  };

  const handleAddServiceAccounts = async () => {
    const targetGroupId = groupId === DEFAULT_ACCESS_GROUP_ID ? systemGroupUuid : groupId;
    if (targetGroupId && selectedIds.length > 0) {
      try {
        await addServiceAccountsMutation.mutateAsync({
          groupId: targetGroupId,
          serviceAccounts: selectedIds,
        });
        // Success notification is handled by the mutation
        postMethod();
      } catch (error) {
        // Error notification is handled by the mutation
        console.error('Failed to add service accounts:', error);
        postMethod();
      }
    } else {
      postMethod();
    }
  };

  const handleConfirm = () => {
    setShowConfirmModal(false);
    // Show the alert that the default group has been changed
    if (onDefaultGroupChanged) {
      onDefaultGroupChanged(true);
    }
    handleAddServiceAccounts();
  };

  return (
    <>
      <Modal
        isOpen
        className="rbac"
        variant={ModalVariant.medium}
        title={intl.formatMessage(messages.addServiceAccount)}
        appendTo={getModalContainer()}
        actions={[
          <Button key="confirm" ouiaId="primary-confirm-button" isDisabled={selectedIds.length === 0} variant="primary" onClick={onSubmit}>
            {intl.formatMessage(messages.addToGroup)}
          </Button>,
          <Button ouiaId="secondary-cancel-button" key="cancel" variant="link" isDisabled={addServiceAccountsMutation.isPending} onClick={onCancel}>
            {intl.formatMessage(messages.cancel)}
          </Button>,
        ]}
        onClose={onCancel}
      >
        <Stack hasGutter>
          <StackItem>
            <Content>
              {intl.formatMessage(messages.addServiceAccountsToGroupDescription)}
              {!onPremServiceAccounts && (
                <Alert
                  className="pf-v6-u-mt-sm rbac-service-accounts-alert"
                  variant="info"
                  component="span"
                  isInline
                  isPlain
                  title={intl.formatMessage(messages.visitServiceAccountsPage, {
                    link: <ExternalLink to="/service-accounts">{intl.formatMessage(messages.serviceAccountsPage)}</ExternalLink>,
                  })}
                />
              )}
            </Content>
          </StackItem>
          <StackItem className="rbac-add-service-account-modal">
            {onPremServiceAccounts ? (
              <OnPremServiceAccountsList initialSelectedServiceAccounts={selectedOnPremAccounts} onSelect={setSelectedOnPremAccounts} />
            ) : (
              <ServiceAccountsList
                initialSelectedServiceAccounts={selectedAccounts}
                onSelect={setSelectedAccounts}
                groupId={groupId === DEFAULT_ACCESS_GROUP_ID ? systemGroupUuid : groupId}
              />
            )}
          </StackItem>
        </Stack>
      </Modal>

      <DefaultGroupChangeModal isOpen={showConfirmModal} onSubmit={handleConfirm} onClose={() => setShowConfirmModal(false)} />
    </>
  );
};

export default AddGroupServiceAccounts;
