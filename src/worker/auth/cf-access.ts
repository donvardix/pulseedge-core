interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface CfAccessJwtPayload {
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  email?: string;
  sub?: string;
}

interface JwksKey extends JsonWebKey {
  kid?: string;
  alg?: string;
}

interface JwksResponse {
  keys?: JwksKey[];
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function decodeBase64UrlToBytes(str: string): Uint8Array | null {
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
    return bytes;
  } catch {
    return null;
  }
}

export function normalizeTeamDomain(input: string): string {
  const trimmed = input.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return trimmed.toLowerCase();
}

export interface CfAccessIdentity {
  email?: string;
  sub?: string;
}

export async function verifyCfAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string,
): Promise<CfAccessIdentity | null> {
  const normalizedDomain = normalizeTeamDomain(teamDomain);
  if (!token || !normalizedDomain || !expectedAud) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const headerBytes = decodeBase64UrlToBytes(headerB64);
  const payloadBytes = decodeBase64UrlToBytes(payloadB64);
  const sigBytes = decodeBase64UrlToBytes(sigB64);
  if (!headerBytes || !payloadBytes || !sigBytes) {
    return null;
  }

  let header: JwtHeader;
  let payload: CfAccessJwtPayload;
  try {
    header = JSON.parse(textDecoder.decode(headerBytes)) as JwtHeader;
    payload = JSON.parse(textDecoder.decode(payloadBytes)) as CfAccessJwtPayload;
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return null;
  }

  const expectedIssuer = `https://${normalizedDomain}`;
  if (payload.iss !== expectedIssuer) {
    return null;
  }

  const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
  if (!audList.includes(expectedAud)) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return null;
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    return null;
  }

  const certsUrl = `${expectedIssuer}/cdn-cgi/access/certs`;
  const res = await fetch(certsUrl, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }

  const jwks = (await res.json()) as JwksResponse;
  const matchingKey = jwks.keys?.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    return null;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchingKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    sigBytes as BufferSource,
    textEncoder.encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) {
    return null;
  }

  return {
    email: payload.email,
    sub: payload.sub,
  };
}
