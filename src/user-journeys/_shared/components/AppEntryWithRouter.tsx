import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Iam } from '../../../Iam';
import { FakeAddressBar } from './FakeAddressBar';
import { FrontendYamlNavigation } from './FrontendYamlNavigation';
import { Page, PageSidebar, PageSidebarBody } from '@patternfly/react-core/dist/dynamic/components/Page';
import { ProductionHeader } from './ProductionHeader';
import { GlobalBreadcrumb } from './GlobalBreadcrumb';

interface AppEntryWithRouterProps {
  initialRoute?: string;
  typingDelay?: number;
  orgAdmin?: boolean;
  userAccessAdministrator?: boolean;
  'platform.rbac.workspaces'?: boolean;
  'platform.rbac.group-service-accounts'?: boolean;
  'platform.rbac.group-service-accounts.stable'?: boolean;
  'platform.rbac.common-auth-model'?: boolean;
  /** On-prem host mode: service accounts come from rbac-mini (the host passes this to Iam) */
  onPremServiceAccounts?: boolean;
}

/**
 * Wrapper component for user journey tests.
 * Uses the production Iam component directly for maximum fidelity.
 * testMode enables test-friendly QueryClient settings (no cache, no retries)
 * while keeping full error handling wired up (403/500 → ApiErrorBoundary).
 * Only adds MemoryRouter (for test navigation) and visual chrome (header, sidebar, breadcrumb).
 */
export const AppEntryWithRouter: React.FC<AppEntryWithRouterProps> = ({ initialRoute = '/iam/user-access/groups', onPremServiceAccounts }) => {
  return (
    <MemoryRouter initialEntries={[initialRoute]}>
      {/* FakeAddressBar must be outside Page to avoid z-index conflicts with masthead */}
      <FakeAddressBar />
      <Page
        masthead={<ProductionHeader />}
        sidebar={
          <PageSidebar>
            <PageSidebarBody>
              <FrontendYamlNavigation />
            </PageSidebarBody>
          </PageSidebar>
        }
      >
        <GlobalBreadcrumb />
        <Routes>
          <Route path="/iam/*" element={<Iam testMode onPremServiceAccounts={onPremServiceAccounts} />} />
        </Routes>
      </Page>
    </MemoryRouter>
  );
};
