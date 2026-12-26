import { Alert } from '@patternfly/react-core/dist/dynamic/components/Alert';
import { Content } from '@patternfly/react-core/dist/dynamic/components/Content';
import { useIntl } from 'react-intl';
import { useFedRAMPMode } from '../../capabilities/useFedRAMPMode';
import { useLegacyUserListUrl } from '../hooks/useLegacyUserListUrl';
import messages from '../../Messages';

export interface UserExportBannerProps {
  /** Whether the current user is an org admin */
  isOrgAdmin: boolean;
}

/**
 * Temporary informational banner directing org admins to the legacy user list
 * for CSV export. Shown at the top of User Access > Users (v1) and
 * Access Management > Users and Groups (v2).
 *
 * Hidden in ITLess / FedRAMP environments where the legacy portal is
 * unavailable.
 *
 * Remove this component once export is available on the console Users page.
 */
export const UserExportBanner = ({ isOrgAdmin }: UserExportBannerProps) => {
  const intl = useIntl();
  const isITLess = useFedRAMPMode();
  const legacyUserListUrl = useLegacyUserListUrl();

  if (isITLess || !isOrgAdmin) {
    return null;
  }

  return (
    <Alert variant="info" isInline title={intl.formatMessage(messages.userExportBannerTitle)} data-testid="user-export-banner">
      {intl.formatMessage(messages.userExportBannerBody, {
        link: (
          <Content component="a" href={legacyUserListUrl} target="_blank" rel="noopener noreferrer">
            {intl.formatMessage(messages.userExportBannerLink)}
          </Content>
        ),
      })}
    </Alert>
  );
};
