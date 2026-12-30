import { ProviderAuthError, ProviderRequestError, type FetchLike } from './types.ts';

export interface HttpJsonResult {
  status: number;
  body: unknown;
}

const DEFAULT_TIMEOUT_MS = 12000;

/**
 * Performs an HTTP request against an OAuth / mail provider with a hard timeout.
 * All URLs passed here are fixed provider endpoints (or validated Graph nextLinks).
 */
export async function requestJson(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; label?: string } = {},
): Promise<HttpJsonResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new ProviderRequestError(
      timeout ? 504 : 502,
      timeout ? 'The email provider did not respond in time.' : 'Could not reach the email provider.',
      timeout ? 'provider_timeout' : 'provider_unreachable',
    );
  }

  const text = await response.text().catch(() => '');
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new ProviderAuthError();
    }
    const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const rawCode =
      (typeof record.error === 'string' ? record.error : undefined) ??
      (typeof (record.error as { code?: unknown } | undefined)?.code === 'string'
        ? String((record.error as { code?: string }).code)
        : undefined) ??
      'provider_error';
    // Never propagate provider messages that might echo sensitive data; only the error code.
    const code = /^[A-Za-z0-9_.-]{1,80}$/.test(rawCode) ? rawCode : 'provider_error';
    const message =
      typeof record.error_description === 'string'
        ? `The email provider rejected the request (${code}).`
        : `The email provider returned an error (${response.status}).`;
    throw new ProviderRequestError(response.status, message, code);
  }

  return { status: response.status, body: body ?? {} };
}

export function formEncode(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, value);
  }
  return search.toString();
}
