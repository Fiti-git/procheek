import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'crypto';

/**
 * AES-256-GCM encryption for settings secrets.
 *
 * The 32-byte key is derived (SHA-256) from APP_ENCRYPTION_KEY so any
 * passphrase length works. Output format is `iv:authTag:ciphertext` in hex.
 *
 * Without APP_ENCRYPTION_KEY set, encryption is refused (callers should treat
 * the store as unavailable and fall back to .env), so we never write a secret
 * under a weak/default key.
 */
const ALGO = 'aes-256-gcm';

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

export function hasEncryptionKey(secret: string | undefined): secret is string {
  return typeof secret === 'string' && secret.length >= 8;
}

export function encryptSecret(plaintext: string, secret: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(payload: string, secret: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted payload');
  }
  const key = deriveKey(secret);
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return dec.toString('utf8');
}

/** Masks a secret for display: shows last 4 chars, e.g. "••••••••abcd". */
export function maskSecret(value: string): string {
  if (!value) return '';
  const tail = value.slice(-4);
  return `${'•'.repeat(8)}${tail}`;
}
