import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import { ActiveUsersAdminView } from './ActiveUsersAdminView';
import { DECORATOR_ARG_TYPES, DEFAULT_DECORATOR_ARGS, StoryArgs } from '../../../../.storybook/types';

// Component props + decorator arguments
type AdminViewStoryArgs = StoryArgs<React.ComponentProps<typeof ActiveUsersAdminView>>;

const meta: Meta<AdminViewStoryArgs> = {
  component: ActiveUsersAdminView,
  // This component will have an automatically generated Autodocs entry: https://storybook.js.org/docs/writing-docs/autodocs
  tags: ['autodocs', 'perm:org-admin'],
  parameters: {
    // More on how to position stories at: https://storybook.js.org/docs/configure/story-layout
    docs: {
      description: {
        component: `
ActiveUsersAdminView displays a descriptive text with a link to the Red Hat User Management page.
This component is used to provide users with information about user management and directs them to the external user management interface.

## Features
- Displays internationalized user description message
- Provides customizable link text and description
- Opens user management in a new tab with proper security attributes
- Automatically resolves the environment-specific Red Hat domain via \`useLegacyUserListUrl\`
- Includes external link icon for visual indication
        `,
      },
    },
    // Set default permissions for this component's stories
    orgAdmin: true,
    permissions: ['rbac:*:*'],
  },
  decorators: [
    (Story) => (
      <div style={{ padding: '20px', maxWidth: '600px' }}>
        <Story />
      </div>
    ),
  ],
  args: {
    linkTitle: 'Red Hat User Management page',
    linkDescription: '',
    // Default decorator values
    ...DEFAULT_DECORATOR_ARGS,
  },
  argTypes: {
    // Component-specific props
    linkTitle: {
      description: 'Text content for the clickable link',
      control: 'text',
      table: {
        type: { summary: 'string' },
        defaultValue: { summary: '"Red Hat User Management page"' },
      },
    },
    linkDescription: {
      description: 'Additional descriptive text that appears before the link',
      control: 'text',
      table: {
        type: { summary: 'string' },
        defaultValue: { summary: '""' },
      },
    },
    // Shared decorator controls
    ...DECORATOR_ARG_TYPES,
  },
} satisfies Meta<AdminViewStoryArgs>;

export default meta;
type Story = StoryObj<AdminViewStoryArgs>;

/**
 * Default configuration — the URL is resolved automatically from the
 * platform environment (production, staging, etc.).
 */
export const Default: Story = {
  args: {
    linkTitle: 'Red Hat User Management page',
    linkDescription: '',
  },
};

/**
 * Custom link title for different contexts
 */
export const CustomLinkTitle: Story = {
  args: {
    linkTitle: 'Red Hat Account Management',
    linkDescription: '',
  },
};

/**
 * With additional descriptive text before the link
 */
export const WithDescription: Story = {
  args: {
    linkTitle: 'user management interface',
    linkDescription: 'For detailed user administration, visit the ',
  },
};

/**
 * Complete example with all customizations
 */
export const FullyCustomized: Story = {
  args: {
    linkTitle: 'comprehensive user administration portal',
    linkDescription: 'To manage users across your organization, access the ',
  },
};

/**
 * User Access Administrator permissions (different from orgAdmin)
 */
export const UserAccessAdmin: Story = {
  tags: ['perm:user-access-admin'],
  parameters: {
    orgAdmin: false,
    permissions: ['rbac:*:*'],
  },
  args: {
    linkTitle: 'Red Hat User Management page',
    linkDescription: '',
  },
};
