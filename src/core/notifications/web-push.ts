const TEXT_ENCODER = new TextEncoder();

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  gone: boolean;
  error?: string;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const buffer = new ArrayBuffer(total);
  const out = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(bytes.byteLength);
  const copy = new Uint8Array(buffer);
  copy.set(bytes);
  return copy;
}

function utf8Bytes(text: string): Uint8Array<ArrayBuffer> {
  return toArrayBufferView(TEXT_ENCODER.encode(text));
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  if (lower === '::1' || lower === '[::1]') {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4Match) return false;
  const a = Number(ipv4Match[1]);
  const b = Number(ipv4Match[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function validatePushEndpoint(
  endpoint: string,
  allowInsecureLocalhost = false
): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, error: 'Push subscription endpoint must be a valid URL' };
  }

  if (url.username || url.password) {
    return { ok: false, error: 'Push subscription endpoint must not contain credentials' };
  }

  const isLocalHost =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';

  if (url.protocol === 'https:') {
    if (!allowInsecureLocalhost && isPrivateOrLocalHostname(url.hostname)) {
      return { ok: false, error: 'Push subscription endpoint cannot target private hosts' };
    }
    return { ok: true, url };
  }

  if (allowInsecureLocalhost && url.protocol === 'http:' && isLocalHost) {
    return { ok: true, url };
  }

  return { ok: false, error: 'Push subscription endpoint must use HTTPS' };
}

export async function generateVapidKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const jwkPriv = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  if (!jwkPriv.d) {
    throw new Error('Generated P-256 private key missing JWK d scalar');
  }
  return {
    publicKey: toBase64Url(rawPub),
    privateKey: jwkPriv.d,
  };
}

export async function createVapidAuthHeader(opts: {
  endpoint: string;
  subject: string;
  publicKey: string;
  privateKey: string;
  expirationSeconds?: number;
  nowSeconds?: number;
}): Promise<string> {
  const url = new URL(opts.endpoint);
  const aud = url.origin;
  const nowSec = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + (opts.expirationSeconds ?? 12 * 3600);

  const pubBytes = fromBase64Url(opts.publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('VAPID public key must be an uncompressed 65-byte P-256 point');
  }
  const x = toBase64Url(pubBytes.subarray(1, 33));
  const y = toBase64Url(pubBytes.subarray(33, 65));

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: opts.privateKey.trim(),
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const headerSegment = toBase64Url(utf8Bytes(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadSegment = toBase64Url(
    utf8Bytes(
      JSON.stringify({
        aud,
        exp,
        sub: opts.subject,
      })
    )
  );

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      utf8Bytes(signingInput)
    )
  );

  const jwt = `${signingInput}.${toBase64Url(signature)}`;
  return `vapid t=${jwt}, k=${opts.publicKey.trim()}`;
}

export async function encryptWebPushPayload(opts: {
  payload: string;
  p256dh: string;
  auth: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromBase64Url(opts.p256dh);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Subscription p256dh key must be a 65-byte uncompressed P-256 point');
  }
  const authSecret = fromBase64Url(opts.auth);
  if (authSecret.length !== 16) {
    throw new Error('Subscription auth secret must be 16 bytes');
  }

  const uaCryptoKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaCryptoKey },
      asKeyPair.privateKey,
      256
    )
  );

  const keyInfo = concatBytes(utf8Bytes('WebPush: info\0'), uaPublic, asPublic);
  const ecdhKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits']);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: keyInfo },
      ecdhKey,
      256
    )
  );

  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);

  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cekBits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8Bytes('Content-Encoding: aes128gcm\0') },
      ikmKey,
      128
    )
  );
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8Bytes('Content-Encoding: nonce\0') },
      ikmKey,
      96
    )
  );

  const cekKey = await crypto.subtle.importKey('raw', cekBits, 'AES-GCM', false, ['encrypt']);
  const paddedPayload = concatBytes(utf8Bytes(opts.payload), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, cekKey, paddedPayload)
  );

  const header = new Uint8Array(new ArrayBuffer(16 + 4 + 1 + 65));
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublic.length;
  header.set(asPublic, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPush(opts: {
  subscription: WebPushSubscriptionInput;
  payload: Record<string, unknown> | string;
  vapid: VapidConfig;
  ttlSeconds?: number;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  fetchImpl?: typeof fetch;
}): Promise<WebPushSendResult> {
  const payloadText =
    typeof opts.payload === 'string' ? opts.payload : JSON.stringify(opts.payload);

  const [authorization, bodyBytes] = await Promise.all([
    createVapidAuthHeader({
      endpoint: opts.subscription.endpoint,
      subject: opts.vapid.subject,
      publicKey: opts.vapid.publicKey,
      privateKey: opts.vapid.privateKey,
    }),
    encryptWebPushPayload({
      payload: payloadText,
      p256dh: opts.subscription.p256dh,
      auth: opts.subscription.auth,
    }),
  ]);

  const fetchFn = opts.fetchImpl ?? fetch;
  const res = await fetchFn(opts.subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(opts.ttlSeconds ?? 86400),
      Urgency: opts.urgency ?? 'normal',
    },
    body: bodyBytes,
  });

  if (res.ok) {
    return { ok: true, status: res.status, gone: false };
  }

  let errText = '';
  try {
    errText = await res.text();
  } catch {
    errText = '';
  }

  return {
    ok: false,
    status: res.status,
    gone: res.status === 404 || res.status === 410,
    error: errText ? `HTTP ${res.status}: ${errText.slice(0, 200)}` : `HTTP ${res.status}`,
  };
}
