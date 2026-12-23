const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(str)) {
    return null;
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    // Reject non-canonical trailing padding bits (e.g. HMAC base64url signature malleability).
    if (bytesToBase64Url(bytes) !== str) {
      return null;
    }
    return bytes;
  } catch {
    return null;
  }
}

export function generateRandomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function generatePublicId(prefix: string, byteLength = 4): string {
  return `${prefix}${generateRandomHex(byteLength)}`;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    baseKey,
    HASH_BITS,
  );
  return new Uint8Array(derived);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const derived = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 1_000_000) {
    return false;
  }
  const salt = base64UrlToBytes(parts[2]);
  const expectedHash = base64UrlToBytes(parts[3]);
  if (!salt || !expectedHash) {
    return false;
  }
  const actualHash = await derivePbkdf2Bits(password, salt, iterations);
  return constantTimeEqual(actualHash, expectedHash);
}

export interface SessionTokenPayload {
  sub: 'admin';
  iat: number;
  exp: number;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signSessionToken(
  payload: SessionTokenPayload,
  secret: string,
): Promise<string> {
  const headerB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, textEncoder.encode(signingInput));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${signingInput}.${sigB64}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<SessionTokenPayload | null> {
  if (!secret || !token) {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const sigBytes = base64UrlToBytes(sigB64);
  if (!sigBytes) {
    return null;
  }
  const key = await importHmacKey(secret);
  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    textEncoder.encode(signingInput),
  );
  if (!constantTimeEqual(sigBytes, new Uint8Array(expectedSigBuffer))) {
    return null;
  }

  const payloadBytes = base64UrlToBytes(payloadB64);
  if (!payloadBytes) {
    return null;
  }

  try {
    const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Partial<SessionTokenPayload>;
    if (parsed.sub !== 'admin') {
      return null;
    }
    if (typeof parsed.exp !== 'number' || typeof parsed.iat !== 'number') {
      return null;
    }
    const nowSec = Math.floor(nowMs / 1000);
    if (parsed.exp <= nowSec) {
      return null;
    }
    return {
      sub: 'admin',
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export interface VisitorHintPayload {
  v: string;
  e: number;
}

export async function signVisitorHint(
  payload: VisitorHintPayload,
  secret: string,
): Promise<string> {
  const bodyB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(bodyB64));
  return `${bodyB64}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function verifyVisitorHint(
  token: string,
  secret: string,
): Promise<VisitorHintPayload | null> {
  if (!secret || !token) {
    return null;
  }
  const dot = token.indexOf('.');
  if (dot <= 0) {
    return null;
  }
  const bodyB64 = token.slice(0, dot);
  const sigBytes = base64UrlToBytes(token.slice(dot + 1));
  if (!sigBytes) {
    return null;
  }
  const key = await importHmacKey(secret);
  const expectedSig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(bodyB64));
  if (!constantTimeEqual(sigBytes, new Uint8Array(expectedSig))) {
    return null;
  }
  const raw = base64UrlToBytes(bodyB64);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(textDecoder.decode(raw)) as Partial<VisitorHintPayload>;
    if (typeof parsed.v !== 'string' || !parsed.v || typeof parsed.e !== 'number') {
      return null;
    }
    return { v: parsed.v, e: parsed.e };
  } catch {
    return null;
  }
}

export async function constantTimeStringEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(a)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(b)),
  ]);
  return constantTimeEqual(new Uint8Array(hashA), new Uint8Array(hashB));
}

export async function deriveFallbackJwtSecret(seed: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`pulseedge-jwt-v1:${seed}`),
  );
  return bytesToBase64Url(new Uint8Array(digest));
}
