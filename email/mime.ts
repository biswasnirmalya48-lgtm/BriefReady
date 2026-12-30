// Safe parsing helpers for email content (Gmail MIME payloads, HTML bodies, headers).

import { stripControlChars } from '../src/lib/briefSchema.ts';
import { ProviderInputError } from './types.ts';

export const EMAIL_LIMITS = {
  maxMessagesPerConversation: 50,
  maxBodyCharsPerMessage: 20000,
  maxMimeParts: 200,
  maxAttachmentBytesIgnored: true,
  maxSnippetChars: 300,
  maxSubjectChars: 300,
  maxHeaderChars: 500,
  maxReplyBodyChars: 20000,
  maxSearchChars: 200,
  maxConversationIdChars: 400,
  maxPageTokenChars: 2048,
} as const;

export function truncateText(value: string, maxChars: number): { text: string; truncated: boolean } {
  if (value.length <= maxChars) return { text: value, truncated: false };
  return { text: value.slice(0, maxChars), truncated: true };
}

/** Removes control characters and newlines from header values. */
export function sanitizeHeaderValue(raw: unknown, maxChars: number = EMAIL_LIMITS.maxHeaderChars): string {
  if (typeof raw !== 'string') return '';
  const cleaned = stripControlChars(raw, false).replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, maxChars);
}

/** Strips control characters from multi-line body text while keeping newlines and tabs. */
export function sanitizeBodyText(raw: string, maxChars: number = EMAIL_LIMITS.maxBodyCharsPerMessage): { text: string; truncated: boolean } {
  const cleaned = stripControlChars(raw, true)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return truncateText(cleaned, maxChars);
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,10});/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? safeFromCodePoint(code) : '';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? safeFromCodePoint(code) : '';
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

function safeFromCodePoint(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

/**
 * Converts untrusted HTML email content into plain text. Script/style/head
 * blocks and all tags are removed. The client renders the result as plain
 * text only (never as HTML), so active content can never execute.
 */
export function htmlToPlainText(html: string, maxChars: number = EMAIL_LIMITS.maxBodyCharsPerMessage): { text: string; truncated: boolean } {
  if (typeof html !== 'string') return { text: '', truncated: false };
  let text = html;
  // Remove dangerous or non-content blocks including their contents.
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');
  text = text.replace(/<(script|style|head|title|noscript|template|svg|object|embed|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  // Preserve line structure for common block elements.
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article|table|ul|ol)\s*>/gi, '\n');
  text = text.replace(/<li\b[^>]*>/gi, '- ');
  // Drop remaining tags (including comments and malformed tags).
  text = text.replace(/<[^>]*>/g, ' ');
  text = decodeHtmlEntities(text);
  // Tidy spacing left behind by removed tags.
  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\s+([.,;:!?])/g, '$1');
  // Neutralize zero-width and bidi override characters via stripControlChars.
  return sanitizeBodyText(text, maxChars);
}

export function decodeBase64Url(data: string): Buffer {
  if (typeof data !== 'string') return Buffer.alloc(0);
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

export interface GmailHeader {
  name?: string;
  value?: string;
}

export interface GmailPayloadPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPayloadPart[];
}

export function getGmailHeader(headers: GmailHeader[] | undefined, name: string): string {
  if (!Array.isArray(headers)) return '';
  const wanted = name.toLowerCase();
  for (const header of headers) {
    if (typeof header?.name === 'string' && header.name.toLowerCase() === wanted) {
      return typeof header.value === 'string' ? header.value : '';
    }
  }
  return '';
}

interface CollectedContent {
  plain: string[];
  html: string[];
}

function isAttachmentPart(part: GmailPayloadPart): boolean {
  if (typeof part.filename === 'string' && part.filename.trim().length > 0) return true;
  if (part.body?.attachmentId) return true;
  return false;
}

const MAX_PART_DEPTH = 12;

function collectGmailParts(part: GmailPayloadPart, collected: CollectedContent, budget: { parts: number }, depth = 0): void {
  if (!part || typeof part !== 'object' || depth > MAX_PART_DEPTH) return;
  budget.parts += 1;
  if (budget.parts > EMAIL_LIMITS.maxMimeParts) return;

  if (Array.isArray(part.parts) && part.parts.length > 0) {
    for (const child of part.parts) {
      collectGmailParts(child, collected, budget, depth + 1);
      if (budget.parts > EMAIL_LIMITS.maxMimeParts) return;
    }
    return;
  }

  if (isAttachmentPart(part)) return;
  const mime = (part.mimeType ?? '').toLowerCase();
  const data = part.body?.data;
  if (typeof data !== 'string' || data.length === 0) return;
  // Refuse to decode absurdly large parts (approx 3 MB base64).
  if (data.length > 4 * 1024 * 1024) return;
  let decoded: string;
  try {
    decoded = decodeBase64Url(data).toString('utf8');
  } catch {
    return;
  }
  if (mime === 'text/plain') {
    collected.plain.push(decoded);
  } else if (mime === 'text/html') {
    collected.html.push(decoded);
  }
}

/**
 * Extracts readable plain text from a Gmail message payload.
 * Prefers text/plain parts and falls back to a sanitized text/html conversion.
 * Attachments are never decoded or downloaded.
 */
export function extractGmailPayloadText(payload: GmailPayloadPart | undefined | null): { text: string; truncated: boolean } {
  if (!payload || typeof payload !== 'object') return { text: '', truncated: false };
  const collected: CollectedContent = { plain: [], html: [] };
  collectGmailParts(payload, collected, { parts: 0 });

  if (collected.plain.length > 0) {
    return sanitizeBodyText(collected.plain.join('\n\n'));
  }
  if (collected.html.length > 0) {
    return htmlToPlainText(collected.html.join('\n'));
  }
  return { text: '', truncated: false };
}

/** Validates a single email address for composing replies. */
const EMAIL_ADDRESS_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function normalizeEmailAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return null;
  if (/[\r\n\u0000]/.test(trimmed)) return null;
  if (!EMAIL_ADDRESS_RE.test(trimmed)) return null;
  return trimmed;
}

function encodeHeaderText(value: string): string {
  // Keep headers ASCII-safe to prevent header injection and encoding issues.
  const clean = sanitizeHeaderValue(value);
  if (!/^[\x20-\x7e]*$/.test(clean)) {
    return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
  }
  return clean;
}

/**
 * Builds a base64url-encoded RFC 5322 plain-text message for Gmail's send API,
 * preserving thread headers when provided.
 */
export function buildGmailRawMessage(params: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const to = normalizeEmailAddress(params.to);
  if (!to) throw new ProviderInputError('The recipient email address is not valid.', 'invalid_recipient');
  const subject = sanitizeHeaderValue(params.subject, EMAIL_LIMITS.maxSubjectChars);
  if (!subject) throw new ProviderInputError('The reply subject is required.', 'invalid_subject');
  const body = stripControlChars(params.body, true).replace(/\r\n?/g, '\n').trim();
  if (!body) throw new ProviderInputError('The reply body is required.', 'empty_body');

  const headerId = (raw: string | null | undefined): string => {
    const cleaned = sanitizeHeaderValue(raw ?? '').replace(/^[<\s]+|[>\s]+$/g, '');
    return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~@[\]-]{3,998}$/.test(cleaned) ? `<${cleaned}>` : '';
  };

  const headers: string[] = [`To: ${to}`, `Subject: ${encodeHeaderText(subject)}`];
  const inReplyTo = headerId(params.inReplyTo);
  if (inReplyTo) headers.push(`In-Reply-To: ${inReplyTo}`);
  const references = headerId(params.references) || inReplyTo;
  if (references) headers.push(`References: ${references}`);
  headers.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64');

  // Base64 body avoids any 8-bit / dot-stuffing issues.
  const bodyBase64 = Buffer.from(body, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  const raw = `${headers.join('\r\n')}\r\n\r\n${bodyBase64}\r\n`;
  return Buffer.from(raw, 'utf8').toString('base64url');
}

const GMAIL_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
export function assertGmailId(value: unknown, label = 'conversation'): string {
  if (typeof value !== 'string' || !GMAIL_ID_RE.test(value)) {
    throw new ProviderInputError(`Invalid ${label} id.`, 'invalid_id');
  }
  return value;
}

const GMAIL_PAGE_TOKEN_RE = /^[A-Za-z0-9_\-=+/]{1,512}$/;
export function assertGmailPageToken(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 512 || !GMAIL_PAGE_TOKEN_RE.test(value)) {
    throw new ProviderInputError('Invalid page token.', 'invalid_page_token');
  }
  return value;
}

const GRAPH_CONVERSATION_ID_RE = /^[A-Za-z0-9+/=_-]{1,400}$/;
export function assertGraphConversationId(value: unknown): string {
  if (typeof value !== 'string' || !GRAPH_CONVERSATION_ID_RE.test(value)) {
    throw new ProviderInputError('Invalid conversation id.', 'invalid_id');
  }
  return value;
}

/** Only Microsoft Graph nextLinks are accepted; prevents arbitrary URL fetching. */
export function assertGraphNextLink(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > EMAIL_LIMITS.maxPageTokenChars) {
    throw new ProviderInputError('Invalid page token.', 'invalid_page_token');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ProviderInputError('Invalid page token.', 'invalid_page_token');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'graph.microsoft.com' || !parsed.pathname.startsWith('/v1.0/')) {
    throw new ProviderInputError('Invalid page token.', 'invalid_page_token');
  }
  return parsed.toString();
}
