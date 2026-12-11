/** CIAM-12578: the SAT login username is derived from its stable client ID. */
export function getServiceAccountIdentifier(clientId: string, serviceAccountType: string | undefined, satEnabled: boolean): string {
  return satEnabled && serviceAccountType === 'service_access_token' ? `|service-account-${clientId}` : clientId;
}

/** CIAM expiresAt is normalized to milliseconds by the service-account API layer. */
export function formatServiceAccountExpirationDate(expiresAt: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(expiresAt);
}
