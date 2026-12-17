/**
 * Which groups the RBAC API protects, so the UI does not offer actions it would refuse.
 */

interface GroupFlags {
  platform_default?: boolean;
  admin_default?: boolean;
  system?: boolean;
}

/**
 * Groups whose name or existence the API protects: the default groups, and system groups
 * such as rbac-mini's reporting bootstrap group (upstream protect_special_groups refuses
 * UPDATE and DELETE on them).
 */
export const isProtectedGroup = (group: GroupFlags) => Boolean(group.platform_default || group.admin_default || group.system);

/**
 * Groups whose roles cannot be changed: the admin default group, and system groups that are
 * not the platform default group. On SaaS the only such system groups are the default groups,
 * and changing the roles of the platform default group creates a custom default group. In
 * rbac-mini it is the reporting bootstrap group, whose roles apply to every reporting client.
 */
export const hasReadOnlyRoles = (group: GroupFlags) => Boolean(group.admin_default || (group.system && !group.platform_default));
