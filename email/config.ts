// Environment configuration for the email assistant.
// No secrets are logged or exposed to the browser.

export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

export interface OutlookClientConfig extends OAuthClientConfig {
  tenantId: string;
}

export interface EmailConfig {
  appUrl: string | null;
  tokenSecret: string;
  gmail: OAuthClientConfig | null;
  outlook: OutlookClientConfig | null;
}

const TENANT_RE = /^(common|organizations|consumers|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
const MIN_SECRET_LENGTH = 32;

export function normalizeHttpUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Returns a list of configuration problems (never includes secret values).
 * Empty list means the email assistant configuration is valid (or fully absent).
 */
export function validateEmailConfigEnv(env: NodeJS.ProcessEnv): string[] {
  const errors: string[] = [];
  const gmailId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const gmailSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const outlookId = env.MICROSOFT_CLIENT_ID?.trim() ?? '';
  const outlookSecret = env.MICROSOFT_CLIENT_SECRET?.trim() ?? '';
  const tenant = env.MICROSOFT_TENANT_ID?.trim() || 'common';
  const tokenSecret = env.EMAIL_TOKEN_SECRET?.trim() ?? '';

  const gmailTouched = Boolean(gmailId || gmailSecret);
  const outlookTouched = Boolean(outlookId || outlookSecret || env.MICROSOFT_TENANT_ID?.trim());
  const anyProvider = gmailTouched || outlookTouched;

  if (gmailTouched && (!gmailId || !gmailSecret)) {
    errors.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together.');
  }
  if (outlookTouched && (!outlookId || !outlookSecret)) {
    errors.push('MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET must be set together.');
  }
  if (!TENANT_RE.test(tenant)) {
    errors.push('MICROSOFT_TENANT_ID must be "common", "organizations", "consumers", or a tenant GUID.');
  }
  if (anyProvider) {
    if (!tokenSecret) {
      errors.push('EMAIL_TOKEN_SECRET is required when Gmail or Outlook is configured.');
    } else if (tokenSecret.length < MIN_SECRET_LENGTH) {
      errors.push(`EMAIL_TOKEN_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
    }
  } else if (tokenSecret && tokenSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`EMAIL_TOKEN_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
  }
  if (env.APP_URL?.trim() && !normalizeHttpUrl(env.APP_URL)) {
    errors.push('APP_URL must be a valid http:// or https:// URL.');
  }
  return errors;
}

/**
 * Builds the runtime email configuration. Throws when the configuration is
 * invalid so the caller can fail closed with a clear, secret-free error.
 */
export function readEmailConfig(env: NodeJS.ProcessEnv): EmailConfig {
  const errors = validateEmailConfigEnv(env);
  if (errors.length > 0) {
    throw new Error(`Invalid email assistant configuration: ${errors.join(' ')}`);
  }
  const gmailId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const gmailSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const outlookId = env.MICROSOFT_CLIENT_ID?.trim() ?? '';
  const outlookSecret = env.MICROSOFT_CLIENT_SECRET?.trim() ?? '';
  return {
    appUrl: normalizeHttpUrl(env.APP_URL),
    tokenSecret: env.EMAIL_TOKEN_SECRET?.trim() ?? '',
    gmail: gmailId && gmailSecret ? { clientId: gmailId, clientSecret: gmailSecret } : null,
    outlook:
      outlookId && outlookSecret
        ? {
            clientId: outlookId,
            clientSecret: outlookSecret,
            tenantId: env.MICROSOFT_TENANT_ID?.trim() || 'common',
          }
        : null,
  };
}
