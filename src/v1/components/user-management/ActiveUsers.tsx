import useUserData from '../../hooks/useUserData';
import { useFedRAMPMode } from '../../../capabilities/useFedRAMPMode';
import React, { FunctionComponent } from 'react';
import { ActiveUsersAdminView } from './ActiveUsersAdminView';
import { ActiveUsersNonAdminView } from './ActiveUsersNonAdminView';

type ActiveUserProps = {
  linkDescription?: string;
  linkTitle?: string;
  children?: React.ReactNode;
};

export const ActiveUsers: FunctionComponent<ActiveUserProps> = ({ linkDescription, linkTitle, children }) => {
  const { orgAdmin } = useUserData();
  const isITLess = useFedRAMPMode();
  return !isITLess && orgAdmin ? (
    <ActiveUsersAdminView linkDescription={linkDescription} linkTitle={linkTitle}>
      {children}
    </ActiveUsersAdminView>
  ) : (
    <ActiveUsersNonAdminView>{children}</ActiveUsersNonAdminView>
  );
};
