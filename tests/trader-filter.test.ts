import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';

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
  return setCookie.split(';')[0];
}

describe('Trader Profile & Listing Filter', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('returns public trader profile without private fields and 404 for unknown IDs', async () => {
    const res = await env.app.fetch(new Request('http://localhost/api/users/user_diego'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      trader: {
        id: string;
        name: string;
        bio: string;
        privacy: string;
        ratingAvg: number;
        ratingsCount: number;
        tradesCompleted: number;
        areas: string[];
        listingCounts: { total: number; offerTrade: number; want: number; offerGift: number };
        email?: unknown;
        preferences?: unknown;
        logisticsPreferences?: unknown;
      };
    };

    expect(body.trader.id).toBe('user_diego');
    expect(body.trader.name).toBe('Diego Morales');
    expect(body.trader.bio).toContain('Product designer');
    expect(body.trader.listingCounts.total).toBeGreaterThan(0);
    expect(body.trader.areas.length).toBeGreaterThan(0);
    expect(body.trader.email).toBeUndefined();
    expect(body.trader.preferences).toBeUndefined();
    expect(body.trader.logisticsPreferences).toBeUndefined();

    const missingRes = await env.app.fetch(new Request('http://localhost/api/users/user_missing_999'));
    expect(missingRes.status).toBe(404);
  });

  it('enforces privacy rules on trader bio across anonymous, signed-in, and owner requests', async () => {
    const diegoCookie = await signInAndGetCookie(env.app, 'diego@barter.local', 'barter1234');
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');

    // Set Diego to members_only
    const memPatch = await env.app.fetch(
      new Request('http://localhost/api/me', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({ privacy: 'members_only' }),
      })
    );
    expect(memPatch.status).toBe(200);

    const anonMemRes = await env.app.fetch(new Request('http://localhost/api/users/user_diego'));
    expect(anonMemRes.status).toBe(200);
    const anonMemBody = (await anonMemRes.json()) as { trader: { bio: string; privacy: string } };
    expect(anonMemBody.trader.privacy).toBe('members_only');
    expect(anonMemBody.trader.bio).toBe('');

    const memberMemRes = await env.app.fetch(
      new Request('http://localhost/api/users/user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(memberMemRes.status).toBe(200);
    const memberMemBody = (await memberMemRes.json()) as { trader: { bio: string } };
    expect(memberMemBody.trader.bio).toContain('Product designer');

    // Set Diego to private
    const privPatch = await env.app.fetch(
      new Request('http://localhost/api/me', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({ privacy: 'private' }),
      })
    );
    expect(privPatch.status).toBe(200);

    const memberPrivRes = await env.app.fetch(
      new Request('http://localhost/api/users/user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(memberPrivRes.status).toBe(200);
    const memberPrivBody = (await memberPrivRes.json()) as { trader: { bio: string } };
    expect(memberPrivBody.trader.bio).toBe('');

    // Owner always sees own bio
    const ownerPrivRes = await env.app.fetch(
      new Request('http://localhost/api/users/user_diego', {
        headers: { cookie: diegoCookie },
      })
    );
    expect(ownerPrivRes.status).toBe(200);
    const ownerPrivBody = (await ownerPrivRes.json()) as { trader: { bio: string } };
    expect(ownerPrivBody.trader.bio).toContain('Product designer');

    // Restore Diego to public
    await env.app.fetch(
      new Request('http://localhost/api/me', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({ privacy: 'public' }),
      })
    );
  });

  it('hides blocked traders from GET /api/users/:id and GET /api/items?ownerId=...', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const diegoCookie = await signInAndGetCookie(env.app, 'diego@barter.local', 'barter1234');

    const blockRes = await env.app.fetch(
      new Request('http://localhost/api/me/blocks', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ blockedUserId: 'user_diego', reason: 'test block' }),
      })
    );
    expect(blockRes.status).toBe(201);

    const profileWhenBlocked = await env.app.fetch(
      new Request('http://localhost/api/users/user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(profileWhenBlocked.status).toBe(404);

    const reverseProfileWhenBlocked = await env.app.fetch(
      new Request('http://localhost/api/users/user_alice', {
        headers: { cookie: diegoCookie },
      })
    );
    expect(reverseProfileWhenBlocked.status).toBe(404);

    const itemsWhenBlocked = await env.app.fetch(
      new Request('http://localhost/api/items?ownerId=user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(itemsWhenBlocked.status).toBe(200);
    const blockedItemsBody = (await itemsWhenBlocked.json()) as { items: unknown[] };
    expect(blockedItemsBody.items).toHaveLength(0);

    // Unblock and verify restoration
    const unblockRes = await env.app.fetch(
      new Request('http://localhost/api/me/blocks/user_diego', {
        method: 'DELETE',
        headers: { cookie: aliceCookie },
      })
    );
    expect(unblockRes.status).toBe(200);

    const profileRestored = await env.app.fetch(
      new Request('http://localhost/api/users/user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(profileRestored.status).toBe(200);

    const itemsRestored = await env.app.fetch(
      new Request('http://localhost/api/items?ownerId=user_diego', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(itemsRestored.status).toBe(200);
    const restoredItemsBody = (await itemsRestored.json()) as { items: unknown[] };
    expect(restoredItemsBody.items.length).toBeGreaterThan(0);
  });

  it('composes GET /api/items?ownerId=<id> cleanly with intent and search q filters', async () => {
    const aliceItemsRes = await env.app.fetch(
      new Request('http://localhost/api/items?ownerId=user_alice')
    );
    expect(aliceItemsRes.status).toBe(200);
    const aliceItems = (await aliceItemsRes.json()) as {
      items: Array<{ ownerId: string; intent: string; name: string }>;
    };
    expect(aliceItems.items.length).toBeGreaterThan(0);
    expect(aliceItems.items.every((i) => i.ownerId === 'user_alice')).toBe(true);

    const aliceOffersRes = await env.app.fetch(
      new Request('http://localhost/api/items?ownerId=user_alice&intent=offer_trade&q=Sony')
    );
    expect(aliceOffersRes.status).toBe(200);
    const aliceOffers = (await aliceOffersRes.json()) as {
      items: Array<{ ownerId: string; intent: string; name: string }>;
    };
    expect(aliceOffers.items.length).toBeGreaterThan(0);
    expect(
      aliceOffers.items.every(
        (i) => i.ownerId === 'user_alice' && i.intent === 'offer_trade'
      )
    ).toBe(true);
    expect(aliceOffers.items.some((i) => /Sony/i.test(i.name))).toBe(true);
  });
});
