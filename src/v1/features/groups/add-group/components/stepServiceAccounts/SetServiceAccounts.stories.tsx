import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import FormRenderer from '@data-driven-forms/react-form-renderer/form-renderer';
import componentMapper from '@data-driven-forms/pf4-component-mapper/component-mapper';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ServiceProvider, useAppServices } from '../../../../../../shared/contexts/ServiceContext';
import { serviceAccountsHandlers } from '../../../../../../shared/data/mocks/serviceAccounts.handlers';
import { usersErrorHandlers, usersHandlers } from '../../../../../../shared/data/mocks/users.handlers';
import { DEFAULT_SERVICE_ACCOUNTS, SAT_SERVICE_ACCOUNT } from '../../../../../../shared/data/mocks/seed';
import { SetServiceAccounts } from './SetServiceAccounts';

// The step writes its selection to the form value; the spy sees it on each render.
const formValueSpy = fn();

const SetServiceAccountsWithForm = () => (
  <MemoryRouter>
    <FormRenderer
      schema={{ fields: [{ component: 'set-service-accounts', name: 'service-accounts-list' }] }}
      componentMapper={{ ...componentMapper, 'set-service-accounts': SetServiceAccounts }}
      FormTemplate={({ formFields }) => <>{formFields}</>}
      onSubmit={fn()}
      subscription={{ values: true }}
      debug={(state) => formValueSpy(state.values['service-accounts-list'])}
    />
  </MemoryRouter>
);

// On-prem the host passes onPremServiceAccounts: rbac-mini lists service
// accounts as principals of type service-account, by username only.
function WithOnPremServiceAccounts(Story: React.ComponentType) {
  const services = useAppServices();
  return (
    <ServiceProvider value={{ ...services, onPremServiceAccounts: true }}>
      <Story />
    </ServiceProvider>
  );
}

const ON_PREM_ACCOUNTS = ['service-account-billing-exporter', 'service-account-cost-management-operator'];
const onPremPrincipals = ON_PREM_ACCOUNTS.map((username) => ({ username, type: 'service-account', is_active: true })) as unknown as Parameters<
  typeof usersHandlers
>[0];

const meta: Meta<typeof SetServiceAccountsWithForm> = {
  component: SetServiceAccountsWithForm,
  parameters: {
    featureFlags: { 'platform.service-accounts.sat': true },
    msw: { handlers: serviceAccountsHandlers([DEFAULT_SERVICE_ACCOUNTS[0], SAT_SERVICE_ACCOUNT]) },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

export const MixedServiceAccessTokens: Story = {
  tags: ['ff:platform.service-accounts.sat'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.findByText('Token')).resolves.toBeVisible();
    await expect(canvas.findByText(`|service-account-${SAT_SERVICE_ACCOUNT.clientId}`)).resolves.toBeVisible();
  },
};

/** SaaS keeps the link to the Service Accounts page, where SSO accounts are managed. */
export const SaaSServiceAccountsLink: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.findByText(/To add, reset credentials, or delete service accounts visit the/)).resolves.toBeVisible();
  },
};

/**
 * COST-8769: on-prem the step lists rbac-mini's service accounts by username, with no
 * SSO columns and no link to the SaaS Service Accounts page, and the selection carries
 * the username as the add-call id.
 */
export const OnPremServiceAccounts: Story = {
  decorators: [WithOnPremServiceAccounts],
  parameters: { msw: { handlers: usersHandlers(onPremPrincipals) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const exporter = ON_PREM_ACCOUNTS[0];
    await expect(canvas.findByText(exporter)).resolves.toBeVisible();
    expect(canvas.getByRole('columnheader', { name: 'Username' })).toBeVisible();
    expect(canvas.queryByRole('columnheader', { name: 'Client ID' })).not.toBeInTheDocument();
    expect(canvas.queryByText(/To add, reset credentials, or delete service accounts visit the/)).not.toBeInTheDocument();

    const row = canvas.getByText(exporter).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('checkbox'));
    await waitFor(() => expect(formValueSpy).toHaveBeenLastCalledWith([{ uuid: exporter, membershipId: exporter, label: exporter }]));
  },
};

/** On-prem list failure: the step shows the table error state, not a crash or a stuck spinner. */
export const OnPremServiceAccountsError: Story = {
  decorators: [WithOnPremServiceAccounts],
  parameters: { msw: { handlers: usersErrorHandlers(500) } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).findByText('Unable to load data')).resolves.toBeVisible();
  },
};
