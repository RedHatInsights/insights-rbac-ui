import { useMemo } from 'react';
import { usePlatformEnvironment } from './usePlatformEnvironment';

/**
 * Returns the environment-specific URL for the legacy Red Hat user management
 * page. On staging the URL points to the staging portal; on production it
 * points to the production portal.
 *
 * Extracted so both the Users page description link
 * (`ActiveUsersAdminView`) and the temporary export banner
 * (`UserExportBanner`) share the same URL construction logic.
 */
export const useLegacyUserListUrl = (): string => {
  const { environment } = usePlatformEnvironment();

  return useMemo(() => {
    const prefix = environment === 'production' ? '' : `${environment}.`;
    return `https://www.${prefix}redhat.com/wapps/ugc/protected/usermgt/userList.html`;
  }, [environment]);
};
