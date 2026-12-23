import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Group, Principal, ServiceAccount } from '../../shared/data/mocks/db';
import { createInventoryHandlers } from '../../shared/data/mocks/inventory.handlers';
import { DEFAULT_GROUPS, DEFAULT_USERS, GROUP_ENGINEERING } from '../../shared/data/mocks/seed';
import { createV1MockDb } from '../../v1/data/mocks/db';
import { createV1Handlers } from '../../v1/data/mocks/handlers';
import { DEFAULT_V1_ROLES } from '../../v1/data/mocks/seed';
import {
  clickTab,
  clickWizardNext,
  confirmDestructiveModal,
  waitForContentReady,
  waitForModal,
  waitForModalClose,
  waitForNotification,
} from '../../test-utils/interactionHelpers';
import { ENVIRONMENTS } from '../_shared/environments';
import { Story, TEST_TIMEOUTS, meta, navigateToPage, resetStoryState, verifySuccessNotification } from './_v1OrgAdminSetup';
import { clearAndType } from '../../test-utils/interactionHelpers';
import { fillAddGroupWizardForm } from '../../v1/features/groups/add-group/AddGroupWizard.helpers';

// On-prem, the host passes onPremServiceAccounts to Iam: service accounts are rbac-mini
// principals of type service-account, and only org admins may change their group membership.

const OPERATOR = 'service-account-cost-management-operator';
const EXPORTER = 'service-account-billing-exporter';

const serviceAccountPrincipal = (username: string) =>
  ({ username, email: '', first_name: '', last_name: '', is_active: true, is_org_admin: false, type: 'service-account' }) as Principal;
// Mini returns service-account group members as {username, type} without a client ID.
const serviceAccountMember = (username: string): ServiceAccount => ({ username, type: 'service-account', clientId: '', name: username });

const BOOTSTRAP_GROUP: Group = {
  uuid: 'onprem-reporting',
  name: 'Cost Management reporting service accounts',
  description: 'CMMO / service-account Sources access',
  principalCount: 1,
  roleCount: 1,
  created: '2026-12-11T00:00:00Z',
  modified: '2026-12-11T00:00:00Z',
  platform_default: false,
  admin_default: false,
  system: true,
};

const onPremDb = createV1MockDb({
  groups: [...DEFAULT_GROUPS, BOOTSTRAP_GROUP],
  users: [...DEFAULT_USERS, serviceAccountPrincipal(OPERATOR), serviceAccountPrincipal(EXPORTER)],
  roles: DEFAULT_V1_ROLES,
  groupServiceAccounts: [
    [BOOTSTRAP_GROUP.uuid, [serviceAccountMember(OPERATOR)]],
    [GROUP_ENGINEERING.uuid, []],
  ],
});

const addMembersSpy = fn();
const removeMembersSpy = fn();

const onPremHandlers = [
  ...createV1Handlers(onPremDb, {
    groups: {
      // Mini's ?service_account= returns the groups that contain that service-account principal.
      groupsForServiceAccount: (username) =>
        onPremDb.groups.all().filter((group) => (onPremDb.groupServiceAccounts.get(group.uuid) ?? []).some((member) => member.username === username)),
    },
    groupMembers: { onAddMembers: addMembersSpy, onRemoveMembers: removeMembersSpy },
  }),
  ...createInventoryHandlers(),
];

export default {
  ...meta,
  title: 'User Journeys/Production/V1 (Current)/Org Admin/On-prem Service Accounts',
  tags: ['prod-org-admin', 'onprem-service-accounts'],
  args: { ...meta.args, onPremServiceAccounts: true },
  parameters: { ...meta.parameters, msw: { handlers: onPremHandlers } },
};

async function openScopedGroups(user: ReturnType<typeof userEvent.setup>, canvas: ReturnType<typeof within>, username: string) {
  await user.click(await canvas.findByRole('link', { name: username }, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT }));
  await expect(canvas.findByRole('heading', { name: new RegExp(username) })).resolves.toBeVisible();
}

async function openEngineeringServiceAccounts(user: ReturnType<typeof userEvent.setup>, canvas: ReturnType<typeof within>) {
  await user.click(await canvas.findByRole('link', { name: GROUP_ENGINEERING.name }));
  await clickTab(user, canvas, /service accounts/i);
}

export const ServiceAccountMembershipJourney: Story = {
  name: 'Grant and revoke a role group for a service account',
  args: { initialRoute: '/iam/user-access/users?type=service-account' },
  play: async ({ canvasElement, step, args }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup({ delay: args.typingDelay ?? 30 });

    await step('Reset state', async () => {
      await resetStoryState(onPremDb);
      addMembersSpy.mockClear();
      removeMembersSpy.mockClear();
      await waitForContentReady(canvasElement);
    });

    await step('Users lists the service accounts; the operator is only in the bootstrap group', async () => {
      await expect(canvas.findByRole('link', { name: EXPORTER }, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT })).resolves.toBeVisible();
      await openScopedGroups(user, canvas, OPERATOR);
      await expect(canvas.findByRole('link', { name: BOOTSTRAP_GROUP.name })).resolves.toBeVisible();
      expect(canvas.queryByRole('link', { name: GROUP_ENGINEERING.name })).not.toBeInTheDocument();
    });

    await step('Add the exporter to Engineering through the real dialog', async () => {
      await user.click(await canvas.findByRole('link', { name: 'View all groups' }));
      await openEngineeringServiceAccounts(user, canvas);
      await user.click(await canvas.findByRole('button', { name: /add service account/i }));
      const modal = await waitForModal();
      const exporterRow = (await modal.findByText(EXPORTER)).closest('tr') as HTMLElement;
      await user.click(within(exporterRow).getByRole('checkbox'));
      await user.click(modal.getByRole('button', { name: /add to group/i }));
      await waitForModalClose();
      await waitFor(() => expect(addMembersSpy).toHaveBeenCalledWith(GROUP_ENGINEERING.uuid, { usernames: [EXPORTER] }));
      await expect(canvas.findByRole('row', { name: new RegExp(EXPORTER) })).resolves.toBeVisible();
    });

    await step("The exporter's scoped Groups view now lists Engineering", async () => {
      await navigateToPage(user, canvas, 'Users');
      await openScopedGroups(user, canvas, EXPORTER);
      await expect(canvas.findByRole('link', { name: GROUP_ENGINEERING.name })).resolves.toBeVisible();
    });

    await step('Remove the exporter through the real confirmation dialog', async () => {
      await openEngineeringServiceAccounts(user, canvas);
      const row = await canvas.findByRole('row', { name: new RegExp(EXPORTER) });
      await user.click(within(row).getByRole('button', { name: /actions/i }));
      await user.click(await within(document.body).findByRole('menuitem', { name: /remove/i }));
      await confirmDestructiveModal(user, { buttonText: /remove service account/i });
      await waitFor(() => expect(removeMembersSpy).toHaveBeenCalledWith(GROUP_ENGINEERING.uuid, [EXPORTER]));
      await waitFor(() => expect(canvas.queryByRole('row', { name: new RegExp(EXPORTER) })).not.toBeInTheDocument());
    });

    await step("The exporter's scoped Groups view is empty again", async () => {
      await navigateToPage(user, canvas, 'Users');
      await openScopedGroups(user, canvas, EXPORTER);
      // Wait for the loaded result: an absent link alone also passes while the list is loading.
      await expect(canvas.findByText('This service account belongs to no groups')).resolves.toBeVisible();
      expect(canvas.queryByRole('link', { name: GROUP_ENGINEERING.name })).not.toBeInTheDocument();
    });
  },
};

const NEW_GROUP_NAME = 'Billing exporters';

export const CreateGroupWithServiceAccountJourney: Story = {
  name: 'Create a group with a service account in the wizard',
  args: { initialRoute: '/iam/user-access/groups' },
  play: async ({ canvasElement, step, args }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup({ delay: args.typingDelay ?? 30 });

    await step('Reset state', async () => {
      await resetStoryState(onPremDb);
      addMembersSpy.mockClear();
      removeMembersSpy.mockClear();
      await waitForContentReady(canvasElement);
    });

    await step('Open the Create group wizard', async () => {
      await user.click(await canvas.findByRole('button', { name: /create group/i }, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT }));
      await waitForModal();
    });

    // COST-8769: on-prem the wizard has a service-accounts step listing rbac-mini's
    // accounts by username, and Review shows the selected account.
    await step('Pick the exporter on the service-accounts step and submit', async () => {
      await fillAddGroupWizardForm({ name: NEW_GROUP_NAME, serviceAccountName: EXPORTER }, undefined, false, user, step);
      await waitForModalClose();
    });

    await step('The new group was created with the exporter as a member', async () => {
      await verifySuccessNotification();
      await waitFor(() => expect(addMembersSpy).toHaveBeenCalledWith(expect.any(String), { usernames: [EXPORTER] }));
      await expect(canvas.findByRole('link', { name: NEW_GROUP_NAME })).resolves.toBeVisible();
    });

    await step("The exporter's scoped Groups view lists the new group", async () => {
      await navigateToPage(user, canvas, 'Users');
      await openScopedGroups(user, canvas, EXPORTER);
      await expect(canvas.findByRole('link', { name: NEW_GROUP_NAME })).resolves.toBeVisible();
    });
  },
};

// Adding the service accounts fails after the group was created.
const failingAddHandlers = [
  ...createV1Handlers(onPremDb, {
    groups: {
      groupsForServiceAccount: (username) =>
        onPremDb.groups.all().filter((group) => (onPremDb.groupServiceAccounts.get(group.uuid) ?? []).some((member) => member.username === username)),
    },
    groupMembers: { onAddMembers: addMembersSpy, onRemoveMembers: removeMembersSpy, addMembersErrorStatus: 500 },
  }),
  ...createInventoryHandlers(),
];

const PARTIAL_GROUP_NAME = 'Billing exporters (add fails)';

export const CreateGroupServiceAccountAddFails: Story = {
  name: 'Create group: adding the service account fails after the group exists',
  args: { initialRoute: '/iam/user-access/groups' },
  parameters: { msw: { handlers: failingAddHandlers } },
  play: async ({ canvasElement, step, args }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup({ delay: args.typingDelay ?? 30 });

    await step('Reset state', async () => {
      await resetStoryState(onPremDb);
      addMembersSpy.mockClear();
      await waitForContentReady(canvasElement);
    });

    await step('Create the group with the exporter through the wizard', async () => {
      await user.click(await canvas.findByRole('button', { name: /create group/i }, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT }));
      await waitForModal();
      await fillAddGroupWizardForm({ name: PARTIAL_GROUP_NAME, serviceAccountName: EXPORTER }, undefined, false, user, step);
      await waitForModalClose();
    });

    // The group exists, so the wizard must not report a failed creation (a retry
    // would then be refused as a duplicate name): it warns and opens the group's
    // Service accounts tab, where the accounts can be added again.
    await step('A warning names the missing service accounts and the group opens on its Service accounts tab', async () => {
      await waitForNotification(/Group created without service accounts/);
      expect(within(document.body).queryByText(/Error creating group/)).not.toBeInTheDocument();
      // The warning is the only report: the add mutation's own danger toast is suppressed.
      expect(within(document.body).queryByText(/Failed adding service account/)).not.toBeInTheDocument();
      await expect(canvas.findByRole('heading', { name: PARTIAL_GROUP_NAME })).resolves.toBeVisible();
      await expect(canvas.findByRole('tab', { name: /service accounts/i, selected: true })).resolves.toBeVisible();
    });

    await step('The group is listed on the Groups page', async () => {
      // The group page has "Groups" in both the side nav and the breadcrumb.
      const breadcrumb = await canvas.findByRole('navigation', { name: /breadcrumb/i });
      await user.click(within(breadcrumb).getByRole('link', { name: 'Groups' }));
      await expect(canvas.findByRole('link', { name: PARTIAL_GROUP_NAME })).resolves.toBeVisible();
    });
  },
};

// A delegated group writer (rbac:*:* without org admin) can edit groups but Mini rejects
// its service-account membership writes, so the direct dialog URLs are denied.
const delegatedWriter = {
  ...ENVIRONMENTS.PROD_ORG_ADMIN,
  orgAdmin: false,
  permissions: ['rbac:*:*'],
  userIdentity: {
    ...ENVIRONMENTS.PROD_ORG_ADMIN.userIdentity,
    user: { ...ENVIRONMENTS.PROD_ORG_ADMIN.userIdentity!.user, username: 'group-writer', is_org_admin: false },
  },
  msw: { handlers: onPremHandlers },
};

async function expectDialogDenied(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await expect(canvas.findByText("You don't have permission to view this page.", {}, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT })).resolves.toBeVisible();
  expect(within(document.body).queryByRole('dialog')).not.toBeInTheDocument();
  expect(addMembersSpy).not.toHaveBeenCalled();
  expect(removeMembersSpy).not.toHaveBeenCalled();
}

export const DelegatedWriterAddUrlDenied: Story = {
  name: 'Delegated group writer: direct add URL is denied',
  tags: ['perm:user-access-admin'],
  args: { orgAdmin: false, initialRoute: `/iam/user-access/groups/detail/${GROUP_ENGINEERING.uuid}/service-accounts/add-service-account` },
  parameters: delegatedWriter,
  play: async ({ canvasElement }) => {
    await resetStoryState(onPremDb);
    addMembersSpy.mockClear();
    removeMembersSpy.mockClear();
    await expectDialogDenied(canvasElement);
  },
};

export const DelegatedWriterRemoveUrlDenied: Story = {
  name: 'Delegated group writer: direct remove URL is denied',
  tags: ['perm:user-access-admin'],
  args: {
    orgAdmin: false,
    initialRoute: `/iam/user-access/groups/detail/${GROUP_ENGINEERING.uuid}/service-accounts/remove?uuid=${EXPORTER}`,
  },
  parameters: delegatedWriter,
  play: async ({ canvasElement }) => {
    await resetStoryState(onPremDb);
    addMembersSpy.mockClear();
    removeMembersSpy.mockClear();
    await expectDialogDenied(canvasElement);
  },
};

// rbac-mini lets only org admins change service-account membership, so the wizard
// leaves out the service-accounts step for a delegated group writer.
export const DelegatedWriterCreateGroupWithoutServiceAccounts: Story = {
  name: 'Delegated group writer: the Create group wizard has no service-accounts step',
  tags: ['perm:user-access-admin'],
  args: { orgAdmin: false, initialRoute: '/iam/user-access/groups' },
  parameters: delegatedWriter,
  play: async ({ canvasElement, step, args }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup({ delay: args.typingDelay ?? 30 });

    await step('Reset state', async () => {
      await resetStoryState(onPremDb);
      addMembersSpy.mockClear();
      await waitForContentReady(canvasElement);
    });

    await step('Go from the members step straight to Review', async () => {
      await user.click(await canvas.findByRole('button', { name: /create group/i }, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT }));
      const dialog = await waitForModal();
      await clearAndType(user, () => dialog.getByRole('textbox', { name: /name/i }) as HTMLInputElement, 'Writers group');
      await clickWizardNext(user, dialog, { timeout: TEST_TIMEOUTS.ELEMENT_WAIT }); // details -> roles
      await clickWizardNext(user, dialog); // roles -> members
      await clickWizardNext(user, dialog); // members -> review
      await expect(dialog.findByRole('heading', { name: /review details/i })).resolves.toBeVisible();
      expect(dialog.queryByText('Add service accounts')).not.toBeInTheDocument();
    });
  },
};
