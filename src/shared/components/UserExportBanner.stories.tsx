import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { UserExportBanner } from './UserExportBanner';

const meta: Meta<typeof UserExportBanner> = {
  component: UserExportBanner,
  args: {
    isOrgAdmin: true,
  },
};

export default meta;

type Story = StoryObj<typeof UserExportBanner>;

export const OrgAdmin: Story = {
  args: {
    isOrgAdmin: true,
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);

    await step('Banner is visible for org admins', async () => {
      const alert = await canvas.findByTestId('user-export-banner');
      await expect(alert).toBeInTheDocument();

      await expect(canvas.findByText('Need to export your user list?')).resolves.toBeInTheDocument();
    });

    await step('Banner contains link to legacy user list', async () => {
      const link = await canvas.findByRole('link', { name: /open the legacy user list/i });
      await expect(link).toHaveAttribute('href', expect.stringContaining('/wapps/ugc/protected/usermgt/userList.html'));
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    await step('Banner mentions export timeline', async () => {
      await expect(canvas.findByText(/export is planned for this page in early 2027/i)).resolves.toBeInTheDocument();
    });
  },
};

export const NonAdmin: Story = {
  args: {
    isOrgAdmin: false,
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);

    await step('Banner is not rendered for non-admins', async () => {
      const alert = canvas.queryByTestId('user-export-banner');
      await expect(alert).not.toBeInTheDocument();
    });
  },
};

export const FedRAMPOrgAdmin: Story = {
  args: {
    isOrgAdmin: true,
  },
  parameters: {
    featureFlags: {
      'platform.rbac.itless': true,
    },
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);

    await step('Banner is hidden in FedRAMP even for org admins', async () => {
      const alert = canvas.queryByTestId('user-export-banner');
      await expect(alert).not.toBeInTheDocument();
    });
  },
};
