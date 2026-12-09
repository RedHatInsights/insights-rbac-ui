import { Content } from '@patternfly/react-core/dist/dynamic/components/Content';
import ExternalLinkAltIcon from '@patternfly/react-icons/dist/dynamic/icons/external-link-alt-icon';
import React, { FunctionComponent } from 'react';
import { useIntl } from 'react-intl';
import { useLegacyUserListUrl } from '../../../shared/hooks/useLegacyUserListUrl';
import messages from '../../../Messages';

type ActiveUserAdminProps = {
  linkDescription?: string;
  linkTitle?: string;
  children?: React.ReactNode;
};

export const ActiveUsersAdminView: FunctionComponent<ActiveUserAdminProps> = ({
  linkDescription = '',
  linkTitle = 'Red Hat User Management page',
  children,
}) => {
  const intl = useIntl();
  const legacyUserListUrl = useLegacyUserListUrl();
  return (
    <>
      <span>
        {`${intl.formatMessage(messages.usersDescriptionAdmin)} `}
        {linkDescription}{' '}
        <Content component="a" href={legacyUserListUrl} target="_blank" rel="noopener noreferrer">
          {linkTitle} <ExternalLinkAltIcon />
        </Content>
        .
      </span>
      {children}
    </>
  );
};
