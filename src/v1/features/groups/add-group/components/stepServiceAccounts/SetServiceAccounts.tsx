import useFieldApi from '@data-driven-forms/react-form-renderer/use-field-api';
import useFormApi from '@data-driven-forms/react-form-renderer/use-form-api';
import { Alert } from '@patternfly/react-core/dist/dynamic/components/Alert';
import { Form } from '@patternfly/react-core/dist/dynamic/components/Form';
import { FormGroup } from '@patternfly/react-core/dist/dynamic/components/Form';
import { Stack, StackItem } from '@patternfly/react-core/dist/dynamic/layouts/Stack';
import { Content } from '@patternfly/react-core/dist/dynamic/components/Content';
import React, { Fragment, useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import messages from '../../../../../../Messages';
import { ExternalLink } from '../../../../../../shared/components/navigation/ExternalLink';
import { useAppServices } from '../../../../../../shared/contexts/ServiceContext';
import { type ServiceAccount, ServiceAccountsList } from './ServiceAccountsList';
import { OnPremServiceAccountsList, type ServiceAccountPickerRow } from './OnPremServiceAccountsList';

interface SetServiceAccountProps {
  name: string;
}

export const SetServiceAccounts: React.FunctionComponent<SetServiceAccountProps> = ({ name }) => {
  const { input } = useFieldApi({ name });
  const intl = useIntl();
  const formOptions = useFormApi();
  // On-prem, Mini lists service accounts by username (ServiceAccountPickerRow);
  // elsewhere they come from SSO (ServiceAccount). Both carry the add-call id in uuid.
  const { onPremServiceAccounts } = useAppServices();
  const [selectedAccounts, setSelectedAccounts] = useState<Array<ServiceAccount | ServiceAccountPickerRow>>(
    formOptions.getState().values['service-accounts-list'] || [],
  );

  useEffect(() => {
    input.onChange(selectedAccounts);
    formOptions.change('service-accounts-list', selectedAccounts);
  }, [selectedAccounts]); // Remove unstable formOptions and input dependencies

  return (
    <Fragment>
      <Form>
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
          <StackItem>
            <FormGroup fieldId="select-service-accounts">
              {onPremServiceAccounts ? (
                <OnPremServiceAccountsList
                  initialSelectedServiceAccounts={selectedAccounts as ServiceAccountPickerRow[]}
                  onSelect={setSelectedAccounts}
                />
              ) : (
                <ServiceAccountsList initialSelectedServiceAccounts={selectedAccounts as ServiceAccount[]} onSelect={setSelectedAccounts} />
              )}
            </FormGroup>
          </StackItem>
        </Stack>
      </Form>
    </Fragment>
  );
};
