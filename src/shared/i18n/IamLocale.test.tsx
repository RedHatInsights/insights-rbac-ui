import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { useIntl } from 'react-intl';
import { describe, expect, it, vi } from 'vitest';
import { Iam } from '../../Iam';
import { useAppServices } from '../contexts/ServiceContext';

const { localeHook } = vi.hoisted(() => ({ localeHook: vi.fn<() => string | undefined>() }));

vi.mock('@redhat-cloud-services/frontend-components/useChromeLocale', () => ({ useChromeLocale: localeHook }));
vi.mock('@redhat-cloud-services/frontend-components-notifications/NotificationsProvider', () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@redhat-cloud-services/frontend-components-notifications/hooks', () => ({ useAddNotification: () => vi.fn() }));
vi.mock('@redhat-cloud-services/frontend-components-notifications/state', () => ({ createStore: () => ({ addNotification: vi.fn() }) }));
vi.mock('./messageCatalogs', () => ({
  messageCatalogs: {
    fr: () => Promise.resolve({ default: { greeting: 'Bonjour' } }),
    ja: () => Promise.resolve({ default: { greeting: 'こんにちは' } }),
  },
}));
vi.mock('../entry/browser', () => ({ createBrowserServices: ({ locale }: { locale: string }) => ({ locale }) }));
vi.mock('../hooks/usePlatformAuth', () => ({ usePlatformAuth: () => ({ getToken: vi.fn() }) }));
vi.mock('../hooks/usePlatformEnvironment', () => ({ usePlatformEnvironment: () => ({ environment: 'stage', ssoUrl: '' }) }));
vi.mock('../hooks/useIdentity', () => ({ useIdentity: () => ({ identity: undefined }) }));
vi.mock('../../capabilities/useFedRAMPMode', () => ({ useFedRAMPMode: () => false }));
vi.mock('../../capabilities/useWorkspacesFlag', () => ({ useWorkspacesFlag: () => false }));
vi.mock('../data/queries/tenant', () => ({ useTenantOptInStatusQuery: () => ({ data: { v2_opted_in: false }, isLoading: false }) }));
vi.mock('../components/QueryClientSetup', () => ({ QueryClientSetup: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../components/ui-states/ApiErrorBoundary', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../v1/IamV1', () => ({ IamV1: () => <LocaleProbe /> }));
vi.mock('../../v2/IamV2', () => ({ IamV2: () => null }));

function LocaleProbe() {
  const intl = useIntl();
  const { locale } = useAppServices();
  return (
    <div>
      <span data-testid="intl-locale">{intl.locale}</span>
      <span data-testid="service-locale">{locale}</span>
      <span>{intl.formatMessage({ id: 'greeting', defaultMessage: 'Hello' })}</span>
    </div>
  );
}

describe('IAM Chrome locale', () => {
  it('loads catalogs and updates both Intl and services when Chrome locale changes', async () => {
    localeHook.mockReturnValue('fr');
    const { rerender } = render(<Iam testMode />);

    expect(await screen.findByText('Bonjour')).toBeTruthy();
    expect(screen.getByTestId('intl-locale').textContent).toBe('fr');
    expect(screen.getByTestId('service-locale').textContent).toBe('fr');

    localeHook.mockReturnValue('ja');
    rerender(<Iam testMode />);
    expect(await screen.findByText('こんにちは')).toBeTruthy();
    expect(screen.getByTestId('intl-locale').textContent).toBe('ja');
    expect(screen.getByTestId('service-locale').textContent).toBe('ja');
  });

  it('falls back to English before Chrome provides a locale', async () => {
    localeHook.mockReturnValue(undefined);
    render(<Iam testMode />);
    await waitFor(() => expect(screen.getByText('Hello')).toBeTruthy());
    expect(screen.getByTestId('intl-locale').textContent).toBe('en');
    expect(screen.getByTestId('service-locale').textContent).toBe('en');
  });
});
