import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import {
  createVapidAuthHeader,
  encryptWebPushPayload,
  fromBase64Url,
  generateVapidKeyPair,
  sendWebPush,
  toBase64Url,
  validatePushEndpoint,
} from '../src/core/notifications/web-push';
import { pushSubscriptions } from '../src/db/schema';

async function signInAndGetCookie(
  app: { fetch: (req: Request) => Promise<Response> | Response },
  email: string,
  password: string
): Promise<string> {
  const res = await app.fetch(
    new Request('http://localhost/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0] ?? '';
}

async function decryptAes128GcmPayload(opts: {
  encrypted: Uint8Array;
  uaKeyPair: CryptoKeyPair;
  uaPublicBytes: Uint8Array;
  authSecret: Uint8Array;
}): Promise<string> {
  const salt = opts.encrypted.subarray(0, 16);
  const rs = new DataView(
    opts.encrypted.buffer,
    opts.encrypted.byteOffset + 16,
    4
  ).getUint32(0, false);
  expect(rs).toBe(4096);
  const idlen = opts.encrypted[20]!;
  expect(idlen).toBe(65);
  const asPublicBytes = opts.encrypted.subarray(21, 21 + idlen);
  const ciphertext = opts.encrypted.subarray(21 + idlen);

  const asPublicKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(asPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: asPublicKey },
      opts.uaKeyPair.privateKey,
      256
    )
  );

  const encoder = new TextEncoder();
  const prefix = encoder.encode('WebPush: info\0');
  const keyInfo = new Uint8Array(prefix.length + opts.uaPublicBytes.length + asPublicBytes.length);
  keyInfo.set(prefix, 0);
  keyInfo.set(opts.uaPublicBytes, prefix.length);
  keyInfo.set(asPublicBytes, prefix.length + opts.uaPublicBytes.length);

  const ecdhKey = await crypto.subtle.importKey('raw', ecdhSecret, 'HKDF', false, ['deriveBits']);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(opts.authSecret),
        info: keyInfo,
      },
      ecdhKey,
      256
    )
  );

  const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const cekBits = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(salt),
        info: encoder.encode('Content-Encoding: aes128gcm\0'),
      },
      ikmKey,
      128
    )
  );
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(salt),
        info: encoder.encode('Content-Encoding: nonce\0'),
      },
      ikmKey,
      96
    )
  );

  const cekKey = await crypto.subtle.importKey('raw', cekBits, 'AES-GCM', false, ['decrypt']);
  const padded = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      cekKey,
      new Uint8Array(ciphertext)
    )
  );

  expect(padded[padded.length - 1]).toBe(0x02);
  return new TextDecoder().decode(padded.subarray(0, padded.length - 1));
}

describe('Web Crypto Web Push (RFC 8291 + RFC 8292)', () => {
  it('generates valid P-256 VAPID keys and signs verifiable ES256 Authorization headers', async () => {
    const vapid = await generateVapidKeyPair();
    const pubBytes = fromBase64Url(vapid.publicKey);
    const privBytes = fromBase64Url(vapid.privateKey);
    expect(pubBytes.length).toBe(65);
    expect(pubBytes[0]).toBe(0x04);
    expect(privBytes.length).toBe(32);

    const header = await createVapidAuthHeader({
      endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/abc123',
      subject: 'mailto:notifications@barterverse.app',
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      nowSeconds: 1_800_000_000,
      expirationSeconds: 3600,
    });

    expect(header.startsWith('vapid t=')).toBe(true);
    const match = /^vapid t=([^,]+), k=([^\s]+)$/.exec(header);
    expect(match).not.toBeNull();
    const jwt = match![1]!;
    const keyToken = match![2]!;
    expect(keyToken).toBe(vapid.publicKey);

    const [hB64, pB64, sB64] = jwt.split('.');
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(pB64!))) as {
      aud: string;
      exp: number;
      sub: string;
    };
    expect(payload.aud).toBe('https://updates.push.services.mozilla.com');
    expect(payload.exp).toBe(1_800_003_600);
    expect(payload.sub).toBe('mailto:notifications@barterverse.app');

    const verifyKey = await crypto.subtle.importKey(
      'raw',
      pubBytes,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      fromBase64Url(sB64!),
      new TextEncoder().encode(`${hB64}.${pB64}`)
    );
    expect(ok).toBe(true);
  });

  it('encrypts payloads using aes128gcm (RFC 8291) and round-trip decrypts cleanly', async () => {
    const uaKeyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    const uaPublicBytes = new Uint8Array(
      await crypto.subtle.exportKey('raw', uaKeyPair.publicKey)
    );
    const authSecret = crypto.getRandomValues(new Uint8Array(16));

    const original = JSON.stringify({
      title: 'New trade message',
      body: 'Alice: Meet at Dolores Park at 3pm?',
      url: '/?tab=trades&tradeId=trade_123',
    });

    const encrypted = await encryptWebPushPayload({
      payload: original,
      p256dh: toBase64Url(uaPublicBytes),
      auth: toBase64Url(authSecret),
    });

    const decrypted = await decryptAes128GcmPayload({
      encrypted,
      uaKeyPair,
      uaPublicBytes,
      authSecret,
    });
    expect(decrypted).toBe(original);
  });

  it('validates push endpoint URLs against SSRF and insecure schemes', () => {
    expect(validatePushEndpoint('https://fcm.googleapis.com/fcm/send/abc', false).ok).toBe(true);
    expect(validatePushEndpoint('http://fcm.googleapis.com/send', false).ok).toBe(false);
    expect(validatePushEndpoint('https://127.0.0.1/push', false).ok).toBe(false);
    expect(validatePushEndpoint('https://10.0.0.5/push', false).ok).toBe(false);
    expect(validatePushEndpoint('http://127.0.0.1:9999/push', true).ok).toBe(true);
  });

  it('dispatches Web Push requests and reports 201 success vs 410 gone', async () => {
    const vapid = await generateVapidKeyPair();
    const uaKeyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    const p256dh = toBase64Url(
      new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey))
    );
    const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

    let capturedHeaders: Headers | null = null;
    const okRes = await sendWebPush({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-1',
        p256dh,
        auth,
      },
      payload: { title: 'Test', body: 'Hello' },
      vapid: { ...vapid, subject: 'mailto:notifications@barterverse.app' },
      fetchImpl: async (_url, init) => {
        capturedHeaders = new Headers(init?.headers);
        return new Response(null, { status: 201 });
      },
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.gone).toBe(false);
    expect(capturedHeaders!.get('Content-Encoding')).toBe('aes128gcm');
    expect(capturedHeaders!.get('Authorization')?.startsWith('vapid t=')).toBe(true);

    const goneRes = await sendWebPush({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-2',
        p256dh,
        auth,
      },
      payload: { title: 'Test', body: 'Expired' },
      vapid: { ...vapid, subject: 'mailto:notifications@barterverse.app' },
      fetchImpl: async () => new Response('Gone', { status: 410 }),
    });
    expect(goneRes.ok).toBe(false);
    expect(goneRes.gone).toBe(true);
    expect(goneRes.status).toBe(410);
  });
});

describe('PWA Notifications & Push Subscription API Integration', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;
  let aliceCookie = '';
  let benCookie = '';
  let tradeId = '';

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
    aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');
  });

  afterAll(async () => {
    await env.close();
  });

  it('exposes notification config and health push readiness', async () => {
    const healthRes = await env.app.fetch(new Request('http://localhost/api/health'));
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { webPushConfigured: boolean };
    expect(typeof healthJson.webPushConfigured).toBe('boolean');

    const cfgRes = await env.app.fetch(new Request('http://localhost/api/notifications/config'));
    expect(cfgRes.status).toBe(200);
    const cfgJson = (await cfgRes.json()) as {
      pushSupportedOnServer: boolean;
      vapidPublicKey: string | null;
    };
    expect(cfgJson.pushSupportedOnServer).toBe(false);
    expect(cfgJson.vapidPublicKey).toBeNull();
  });

  it('emits trade lifecycle, chat, and rating notifications and supports read/read-all', async () => {
    // Alice proposes a trade to Ben
    const proposeRes = await env.app.fetch(
      new Request('http://localhost/api/trades', {
        method: 'POST',
        headers: { cookie: aliceCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Espresso <-> Wiring Swap',
          legs: [
            {
              fromUserId: 'user_alice',
              toUserId: 'user_ben',
              itemId: 'item_alice_espresso',
              wantItemId: 'item_ben_wiring',
            },
            {
              fromUserId: 'user_ben',
              toUserId: 'user_alice',
              itemId: 'item_ben_wiring',
              wantItemId: 'item_alice_espresso',
            },
          ],
        }),
      })
    );
    expect(proposeRes.status).toBe(201);
    const proposeJson = (await proposeRes.json()) as { trade: { id: string } };
    tradeId = proposeJson.trade.id;

    // Ben sees trade_proposed notification
    const benList1 = await env.app.fetch(
      new Request('http://localhost/api/notifications', { headers: { cookie: benCookie } })
    );
    expect(benList1.status).toBe(200);
    const benJson1 = (await benList1.json()) as {
      notifications: Array<{ id: string; kind: string; url: string; readAt: string | null }>;
      unreadCount: number;
    };
    expect(benJson1.unreadCount).toBeGreaterThanOrEqual(1);
    const proposedNotif = benJson1.notifications.find((n) => n.kind === 'trade_proposed');
    expect(proposedNotif).toBeDefined();
    expect(proposedNotif!.url).toContain(`tradeId=${tradeId}`);

    // Ben accepts & sends a chat message -> Alice receives trade_accepted + trade_message
    const acceptRes = await env.app.fetch(
      new Request(`http://localhost/api/trades/${encodeURIComponent(tradeId)}/accept`, {
        method: 'POST',
        headers: { cookie: benCookie },
      })
    );
    expect(acceptRes.status).toBe(200);

    const msgRes = await env.app.fetch(
      new Request(`http://localhost/api/trades/${encodeURIComponent(tradeId)}/messages`, {
        method: 'POST',
        headers: { cookie: benCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ body: 'Let us meet at Ferry Building!' }),
      })
    );
    expect(msgRes.status).toBe(201);

    // Complete trade & rate Alice
    await env.app.fetch(
      new Request(`http://localhost/api/trades/${encodeURIComponent(tradeId)}/complete`, {
        method: 'POST',
        headers: { cookie: aliceCookie },
      })
    );
    await env.app.fetch(
      new Request(`http://localhost/api/trades/${encodeURIComponent(tradeId)}/complete`, {
        method: 'POST',
        headers: { cookie: benCookie },
      })
    );
    const rateRes = await env.app.fetch(
      new Request(`http://localhost/api/trades/${encodeURIComponent(tradeId)}/rate`, {
        method: 'POST',
        headers: { cookie: benCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          rateeUserId: 'user_alice',
          overall: 5,
          responsiveness: 5,
          accuracy: 5,
          communication: 5,
          comment: 'Smooth swap!',
        }),
      })
    );
    expect(rateRes.status).toBe(201);

    // Alice should have trade_accepted, trade_message, trade_completed, and trade_rated notifications
    const aliceListRes = await env.app.fetch(
      new Request('http://localhost/api/notifications', { headers: { cookie: aliceCookie } })
    );
    expect(aliceListRes.status).toBe(200);
    const aliceJson = (await aliceListRes.json()) as {
      notifications: Array<{ id: string; kind: string; body: string; readAt: string | null }>;
      unreadCount: number;
    };
    const kinds = aliceJson.notifications.map((n) => n.kind);
    expect(kinds).toContain('trade_accepted');
    expect(kinds).toContain('trade_message');
    expect(kinds).toContain('trade_completed');
    expect(kinds).toContain('trade_rated');
    const initialUnread = aliceJson.unreadCount;
    expect(initialUnread).toBeGreaterThanOrEqual(4);

    // Mark single notification read
    const firstId = aliceJson.notifications[0]!.id;
    const readOneRes = await env.app.fetch(
      new Request(`http://localhost/api/notifications/${encodeURIComponent(firstId)}/read`, {
        method: 'POST',
        headers: { cookie: aliceCookie },
      })
    );
    expect(readOneRes.status).toBe(200);
    const readOneJson = (await readOneRes.json()) as { unreadCount: number };
    expect(readOneJson.unreadCount).toBe(initialUnread - 1);

    // Mark all read
    const readAllRes = await env.app.fetch(
      new Request('http://localhost/api/notifications/read-all', {
        method: 'POST',
        headers: { cookie: aliceCookie },
      })
    );
    expect(readAllRes.status).toBe(200);
    const readAllJson = (await readAllRes.json()) as { unreadCount: number };
    expect(readAllJson.unreadCount).toBe(0);
  });

  it('persists notification preferences via PATCH /api/me and manages push subscriptions with 410 pruning', async () => {
    const patchRes = await env.app.fetch(
      new Request('http://localhost/api/me', {
        method: 'PATCH',
        headers: { cookie: aliceCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          preferences: {
            notifications: {
              tradeMessages: false,
            },
          },
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as {
      user: {
        preferences: {
          openToThirdParty: boolean;
          notifications: { pushEnabled: boolean; tradeOffers: boolean; tradeMessages: boolean };
        };
      };
    };
    expect(patchJson.user.preferences.openToThirdParty).toBe(true);
    expect(patchJson.user.preferences.notifications.pushEnabled).toBe(true);
    expect(patchJson.user.preferences.notifications.tradeOffers).toBe(true);
    expect(patchJson.user.preferences.notifications.tradeMessages).toBe(false);

    // Subscribe two devices for Alice
    const vapid = await generateVapidKeyPair();
    const uaKeyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    );
    const p256dh = toBase64Url(
      new Uint8Array(await crypto.subtle.exportKey('raw', uaKeyPair.publicKey))
    );
    const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

    const sub1Res = await env.app.fetch(
      new Request('http://localhost/api/notifications/subscriptions', {
        method: 'POST',
        headers: { cookie: aliceCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://fcm.googleapis.com/fcm/send/alice-phone',
          keys: { p256dh, auth },
          deviceLabel: 'Alice Pixel',
        }),
      })
    );
    expect(sub1Res.status).toBe(201);
    const sub1Json = (await sub1Res.json()) as { subscription: { id: string } };

    const sub2Res = await env.app.fetch(
      new Request('http://localhost/api/notifications/subscriptions', {
        method: 'POST',
        headers: { cookie: aliceCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://fcm.googleapis.com/fcm/send/alice-stale',
          keys: { p256dh, auth },
          deviceLabel: 'Old Device',
        }),
      })
    );
    expect(sub2Res.status).toBe(201);

    // Ben cannot delete Alice's subscription
    await env.app.fetch(
      new Request('http://localhost/api/notifications/subscriptions', {
        method: 'DELETE',
        headers: { cookie: benCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ id: sub1Json.subscription.id }),
      })
    );

    const listSubsBefore = await env.app.fetch(
      new Request('http://localhost/api/notifications/subscriptions', {
        headers: { cookie: aliceCookie },
      })
    );
    const listSubsBeforeJson = (await listSubsBefore.json()) as {
      subscriptions: Array<{ id: string; endpoint: string }>;
    };
    expect(listSubsBeforeJson.subscriptions).toHaveLength(2);

    // Wire VAPID + mock pushFetch (201 for alice-phone, 410 for alice-stale)
    env.ports.vapidPublicKey = vapid.publicKey;
    env.ports.vapidPrivateKey = vapid.privateKey;
    env.ports.vapidSubject = 'mailto:notifications@barterverse.app';
    env.ports.pushFetch = async (url) => {
      const target = String(url);
      if (target.endsWith('alice-stale')) {
        return new Response('Gone', { status: 410 });
      }
      return new Response(null, { status: 201 });
    };

    const testPushRes = await env.app.fetch(
      new Request('http://localhost/api/notifications/test', {
        method: 'POST',
        headers: { cookie: aliceCookie },
      })
    );
    expect(testPushRes.status).toBe(201);
    const testPushJson = (await testPushRes.json()) as {
      pushConfigured: boolean;
      pushAttempted: number;
      pushDelivered: number;
      pushFailed: number;
    };
    expect(testPushJson.pushConfigured).toBe(true);
    expect(testPushJson.pushAttempted).toBe(2);
    expect(testPushJson.pushDelivered).toBe(1);
    expect(testPushJson.pushFailed).toBe(1);

    // Stale 410 subscription should have been automatically deleted
    const remaining = await env.ports.db.drizzle
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, 'user_alice'));
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.endpoint).toContain('alice-phone');
  });
});
