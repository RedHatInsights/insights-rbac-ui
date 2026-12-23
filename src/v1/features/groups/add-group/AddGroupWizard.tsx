import React, { useMemo, useState } from 'react';
import { useIntl } from 'react-intl';

import FormRenderer from '@data-driven-forms/react-form-renderer/form-renderer';
import Pf4FormTemplate from '@data-driven-forms/pf4-component-mapper/form-template';
import WarningModal from '@patternfly/react-component-groups/dist/dynamic/WarningModal';
import { schemaBuilder, wizardMapper } from './schema';
import { type ServiceAccount, useAddServiceAccountsToGroupMutation, useCreateGroupMutation } from '../../../../shared/data/queries/groups';
import { type ServiceAccountPickerRow } from './components/stepServiceAccounts/OnPremServiceAccountsList';
import { useAppServices } from '../../../../shared/contexts/ServiceContext';
import { useIdentity } from '../../../../shared/hooks/useIdentity';
import useAppNavigate from '../../../../shared/hooks/useAppNavigate';
import { useServiceAccountsFlag } from '../../../../capabilities/useServiceAccountsFlag';
import { useWorkspacesFlag } from '../../../../capabilities/useWorkspacesFlag';
import pathnames from '../../../utilities/pathnames';
import messages from '../../../../Messages';
import { AddGroupWizardContext } from './add-group-wizard-context';
import { useAddNotification } from '@redhat-cloud-services/frontend-components-notifications/hooks';

const FormTemplate = (props: React.ComponentProps<typeof Pf4FormTemplate>) => <Pf4FormTemplate {...props} showFormControls={false} />;

interface AddGroupWizardProps {
  // No direct props - component receives data from URL params and context
}

export const AddGroupWizard: React.FC<AddGroupWizardProps> = () => {
  const intl = useIntl();
  const navigate = useAppNavigate();
  const addNotification = useAddNotification();

  // React Query mutations
  const { onPremServiceAccounts } = useAppServices();
  const { orgAdmin, ready: identityReady } = useIdentity();
  const createGroupMutation = useCreateGroupMutation();
  // On-prem the wizard reports a failed add itself (warning below), so the
  // mutation's own danger notification would describe the same failure twice.
  const addServiceAccountsMutation = useAddServiceAccountsToGroupMutation({ skipErrorNotification: !!onPremServiceAccounts });

  // Feature flags for wizard configuration. useServiceAccountsFlag is also true
  // on-prem, where the step lists rbac-mini's service accounts (SetServiceAccounts).
  // rbac-mini lets only org admins change service-account membership, so the step
  // is hidden on-prem from delegated group writers, whose add would always fail.
  const enableServiceAccounts = useServiceAccountsFlag() && !(onPremServiceAccounts && identityReady && !orgAdmin);

  const enableWorkspaces = useWorkspacesFlag('m5'); // Master flag

  // When workspaces is enabled, roles are disabled (per business logic)
  const enableRoles = !enableWorkspaces;

  const [cancelWarningVisible, setCancelWarningVisible] = useState<boolean>(false);
  const [submitting] = useState<boolean>(false);
  const [submittingError] = useState<string | null>(null);
  const [wizardError, setWizardError] = useState<boolean | undefined>(undefined);
  const [wizardContextValue, setWizardContextValue] = useState<{
    success: boolean;
    submitting: boolean;
    error: string | null;
    setHideForm: () => void;
    setWizardSuccess: (success: boolean) => void;
  }>({
    success: false,
    submitting: false,
    error: null,
    setHideForm: () => {},
    setWizardSuccess: () => {},
  });

  interface FormData {
    'group-name': string;
    'group-description': string;
    'users-list'?: Array<{ label: string; username?: string; value?: string }>;
    'roles-list'?: Array<{ uuid: string; value?: string }>;
    // On-prem rows are ServiceAccountPickerRow; both shapes carry the uuid the add call takes.
    'service-accounts-list'?: Array<ServiceAccount | ServiceAccountPickerRow>;
  }

  const onSubmit = async (formData: FormData) => {
    const {
      'group-name': name,
      'group-description': description,
      'users-list': users,
      'roles-list': roles,
      'service-accounts-list': serviceAccounts,
    } = formData;

    // Prepare group data
    const groupData = {
      name,
      description,
      // Add users if any are selected
      user_list: users && users.length > 0 ? users.map((user) => ({ username: user.username || user.label || user.value || '' })) : [],
      // Add roles if any are selected
      roles_list: roles && roles.length > 0 ? roles.map((role) => role.uuid || role.value || '').filter(Boolean) : [],
    };

    try {
      if (serviceAccounts && serviceAccounts.length > 0) {
        const invalidServiceAccounts = serviceAccounts.filter((sa) => !sa || !sa.uuid);
        if (invalidServiceAccounts.length > 0) {
          throw new Error('Invalid service accounts data found');
        }
      }

      // Create group with React Query mutation
      const createdGroup = await createGroupMutation.mutateAsync(groupData);

      // Check if group creation actually succeeded
      if (!createdGroup?.uuid) {
        throw new Error('Group creation failed: No UUID returned.');
      }

      // Handle service accounts separately (if enabled). The group exists by now:
      // on-prem, if adding the accounts fails, say so and open the group's Service
      // accounts tab to add them there, instead of reporting a failed group creation
      // that a retry would duplicate. Outside on-prem the error keeps its existing
      // handling (outer catch); the V1 tab route is not served by the V2 experience.
      if (serviceAccounts && serviceAccounts.length > 0) {
        try {
          await addServiceAccountsMutation.mutateAsync({
            groupId: createdGroup.uuid,
            // uuid is the SSO clientId, or on-prem the service account's username
            // (ServiceAccountPickerRow), which is what each environment's add call takes.
            serviceAccounts: serviceAccounts.map((sa) => sa.uuid),
          });
        } catch (error) {
          if (!onPremServiceAccounts) {
            throw error;
          }
          console.error('Group created, adding service accounts failed:', error);
          addNotification({
            variant: 'warning',
            title: intl.formatMessage(messages.groupCreatedWithoutServiceAccountsTitle),
            description: intl.formatMessage(messages.groupCreatedWithoutServiceAccountsDescription),
          });
          navigate(pathnames['group-detail-service-accounts'].link(createdGroup.uuid));
          return;
        }
      }

      // Success! Show notification
      addNotification({
        variant: 'success',
        title: 'Group created successfully',
        description: 'The group has been created and configured successfully.',
      });
      navigate(pathnames.groups.link());
    } catch (error) {
      let description = 'There was an error creating the group. Please try again.';

      const rawMessage = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;

      if (rawMessage) {
        const lowerMessage = rawMessage.toLowerCase();

        if (lowerMessage.includes('service account') && lowerMessage.includes('invalid')) {
          description = 'The service account configuration is invalid. Please verify its credentials and permissions.';
        } else if (lowerMessage.includes('validation')) {
          description = 'Some of the group details are invalid. Please review the form fields and try again.';
        }
      }
      console.error('Error creating group:', error);

      addNotification({
        variant: 'danger',
        title: 'Error creating group',
        description: description,
      });
    }
  };

  const onCancelWarningConfirm = () => {
    setCancelWarningVisible(false);
    navigate(pathnames.groups.link());
  };

  const schema = schemaBuilder(intl, enableServiceAccounts, enableRoles);

  const contextValue = useMemo(
    () => ({
      ...wizardContextValue,
      success: false,
      submitting,
      submittingGroup: false,
      submittingServiceAccounts: false,
      error: wizardError !== undefined ? wizardError : submittingError || undefined,
      setHideForm: () => {},
      setWizardSuccess: (success: boolean) => setWizardContextValue((prev) => ({ ...prev, success })),
      setWizardError,
    }),
    [wizardContextValue, wizardError, submitting, submittingError, setWizardError],
  );

  return (
    <AddGroupWizardContext.Provider value={contextValue}>
      {cancelWarningVisible && (
        <WarningModal
          isOpen={cancelWarningVisible}
          title="Exit group creation?"
          confirmButtonLabel="Exit"
          onClose={() => setCancelWarningVisible(false)}
          onConfirm={onCancelWarningConfirm}
        >
          {'All unsaved changes will be lost. Are you sure you want to exit?'}
        </WarningModal>
      )}
      <FormRenderer
        schema={schema}
        subscription={{ values: true }}
        FormTemplate={FormTemplate}
        componentMapper={wizardMapper}
        onSubmit={onSubmit}
        onCancel={() => setCancelWarningVisible(true)}
      />
    </AddGroupWizardContext.Provider>
  );
};

export default AddGroupWizard;
