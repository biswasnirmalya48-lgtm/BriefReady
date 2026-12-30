import crypto from 'node:crypto';

// AES-256-GCM authenticated encryption for stateless session cookies.
// The key is derived from EMAIL_TOKEN_SECRET with scrypt and a fixed domain salt.

const SALT = 'briefready:email-cookie:v1';
const AAD = Buffer.from('briefready-email-cookie', 'utf8');
const PREFIX = 'v1';

export function deriveKey(secret: string): Buffer {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('EMAIL_TOKEN_SECRET must be at least 32 characters.');
  }
  return crypto.scryptSync(secret, SALT, 32, { N: 16384, r: 8, p: 1 });
}

function keyFrom(secretOrKey: string | Buffer): Buffer {
  return Buffer.isBuffer(secretOrKey) ? secretOrKey : deriveKey(secretOrKey);
}

/**
 * Encrypts a JSON-serializable value to a compact string: v1.<iv>.<tag>.<ciphertext>.
 * All parts are base64url encoded.
 */
export function encryptPayload(value: unknown, secretOrKey: string | Buffer): string {
  const key = keyFrom(secretOrKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

/**
 * Decrypts a payload produced by encryptPayload. Returns null when the value is
 * malformed, tampered with, encrypted with another key, or expired.
 */
export function decryptPayload<T>(
  token: string | undefined | null,
  secretOrKey: string | Buffer,
  now = Date.now(),
): T | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== PREFIX) return null;
  let key: Buffer;
  try {
    key = keyFrom(secretOrKey);
  } catch {
    return null;
  }
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const exp = (parsed as { exp?: unknown }).exp;
    if (typeof exp === 'number' && exp <= now) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256Base64Url(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
