import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { MemoryRouter } from 'react-router-dom';
import { OnPremServiceAccountsList } from './OnPremServiceAccountsList';
import { usersHandlers } from '../../../../../../shared/data/mocks/users.handlers';

const onPremAccounts = Array.from({ length: 25 }, (_, i) => `reporting-sa-${String(i + 1).padStart(2, '0')}`);
const onPremPageSpy = fn();

const meta: Meta<typeof OnPremServiceAccountsList> = {
  component: OnPremServiceAccountsList,
  tags: ['onprem-service-accounts-picker'],
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: { initialSelectedServiceAccounts: [], onSelect: fn() },
  parameters: {
    msw: {
      // Mini lists service accounts as principals of type service-account, with meta.count.
      handlers: usersHandlers(
        onPremAccounts.map((username) => ({ username, type: 'service-account', is_active: true })) as unknown as Parameters<typeof usersHandlers>[0],
        {
          onList: (params: URLSearchParams) =>
            onPremPageSpy({ type: params.get('type'), limit: Number(params.get('limit')), offset: Number(params.get('offset')) }),
        },
      ),
    },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Mini returns the total, so the picker pages with the exact size. */
export const OnPremExactPages: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    onPremPageSpy.mockClear();

    await expect(canvas.findByText('reporting-sa-20')).resolves.toBeVisible();
    expect(onPremPageSpy).toHaveBeenCalledWith({ type: 'service-account', limit: 20, offset: 0 });

    await userEvent.click(canvas.getAllByRole('button', { name: /Go to next page/i })[0]);
    await expect(canvas.findByText('reporting-sa-21')).resolves.toBeVisible();
    expect(canvas.getByText('reporting-sa-25')).toBeVisible();
    expect(canvas.queryByText('reporting-sa-20')).not.toBeInTheDocument();
    expect(onPremPageSpy).toHaveBeenLastCalledWith({ type: 'service-account', limit: 20, offset: 20 });
    expect(canvas.getAllByRole('button', { name: /Go to next page/i })[0]).toBeDisabled();
  },
};

/** Mini only knows the username: no SSO columns, and the selection carries the username as the membership id. */
export const OnPremUsernameOnly: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.findByText('reporting-sa-01')).resolves.toBeVisible();

    expect(canvas.getByRole('columnheader', { name: 'Username' })).toBeVisible();
    for (const header of ['Name', 'Description', 'Client ID', 'Owner', 'Time created']) {
      expect(canvas.queryByRole('columnheader', { name: header })).not.toBeInTheDocument();
    }

    const row = canvas.getByText('reporting-sa-01').closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('checkbox'));
    await waitFor(() =>
      expect(args.onSelect).toHaveBeenLastCalledWith([{ uuid: 'reporting-sa-01', membershipId: 'reporting-sa-01', label: 'reporting-sa-01' }]),
    );
  },
};
