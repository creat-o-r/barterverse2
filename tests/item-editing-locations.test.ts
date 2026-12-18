import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { DEFAULT_LOGISTICS_PREFERENCES, DEFAULT_USER_PREFERENCES } from '../src/core/domain/types';
import { checkStage1Eligibility, type CandidateItemRecord } from '../src/core/matchers/stage1-2';
import { items } from '../src/db/schema';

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

describe('Listing Editing & Multi-Location Support', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('supports area-only saved locations, coordinate saved locations, and PATCH /api/me/locations/:id', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');

    // Area-only saved location (nullable lat/lng)
    const createAreaRes = await env.app.fetch(
      new Request('http://localhost/api/me/locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          label: 'Weekend Cafe',
          displayArea: 'Noe Valley, SF',
          isDefault: false,
        }),
      })
    );
    expect(createAreaRes.status).toBe(201);
    const createdArea = (await createAreaRes.json()) as {
      location: { id: string; label: string; displayArea: string; lat: number | null; lng: number | null; isDefault: boolean };
    };
    expect(createdArea.location.label).toBe('Weekend Cafe');
    expect(createdArea.location.displayArea).toBe('Noe Valley, SF');
    expect(createdArea.location.lat).toBeNull();
    expect(createdArea.location.lng).toBeNull();

    // Reject half-specified coordinates
    const badRes = await env.app.fetch(
      new Request('http://localhost/api/me/locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          label: 'Bad Spot',
          displayArea: 'Nowhere',
          lat: 37.77,
        }),
      })
    );
    expect(badRes.status).toBe(400);

    // PATCH saved location with coordinates and make it default
    const patchRes = await env.app.fetch(
      new Request(`http://localhost/api/me/locations/${createdArea.location.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          label: 'Noe Studio',
          displayArea: 'Noe Valley, San Francisco',
          lat: 37.7502,
          lng: -122.4337,
          isDefault: true,
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      location: { id: string; label: string; displayArea: string; lat: number | null; lng: number | null; isDefault: boolean };
    };
    expect(patched.location.label).toBe('Noe Studio');
    expect(patched.location.displayArea).toBe('Noe Valley, San Francisco');
    expect(patched.location.lat).toBeCloseTo(37.7502, 4);
    expect(patched.location.isDefault).toBe(true);

    // Reset Alice's original default location back so other tests are unaffected
    await env.app.fetch(
      new Request('http://localhost/api/me/locations/loc_alice_sf', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ isDefault: true }),
      })
    );
  });

  it('creates and edits listings with multiple locations, enforces ownership & gift invariants, and syncs return wants', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');

    const createRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          itemKind: 'physical',
          flexibility: 'category',
          condition: 'good',
          category: 'Electronics',
          name: 'Multi-Loc Synth',
          description: 'Clean desktop synth available in multiple spots.',
          deliveryMethods: ['public_meetup', 'pickup'],
          locations: [
            { locationId: 'loc_alice_sf', displayArea: 'Mission District, SF' },
            { displayArea: 'Downtown Berkeley', lat: 37.8715, lng: -122.273 },
          ],
          returnWants: [{ name: 'Studio Monitor Pair', category: 'Audio & Music' }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      item: {
        id: string;
        locationId: string | null;
        displayArea: string | null;
        lat: number | null;
        lng: number | null;
        locations: Array<{ locationId?: string | null; label?: string | null; displayArea: string; lat?: number | null; lng?: number | null }>;
      };
      createdReturnWants: Array<{ id: string; locations: Array<{ displayArea: string }> }>;
    };

    expect(createdJson.item.locationId).toBe('loc_alice_sf');
    expect(createdJson.item.displayArea).toBe('Mission District, SF');
    expect(createdJson.item.locations).toHaveLength(2);
    expect(createdJson.item.locations[1].displayArea).toBe('Downtown Berkeley');
    expect(createdJson.createdReturnWants).toHaveLength(1);
    expect(createdJson.createdReturnWants[0].locations).toHaveLength(2);

    // Non-owner cannot PATCH
    const forbiddenRes = await env.app.fetch(
      new Request(`http://localhost/api/items/${createdJson.item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({ name: 'Hacked Title' }),
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // Owner edits locations (promotes Berkeley + adds Embarcadero), dates, and switches to gift
    const patchRes = await env.app.fetch(
      new Request(`http://localhost/api/items/${createdJson.item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: 'Multi-Loc Synth Updated',
          intent: 'offer_gift',
          desiredSummary: 'Should be cleared by gift invariant',
          availableFrom: '2026-12-20T00:00:00.000Z',
          availableUntil: '2026-12-30T00:00:00.000Z',
          locations: [
            { displayArea: 'Downtown Berkeley', lat: 37.8715, lng: -122.273 },
            { displayArea: 'Embarcadero, SF', lat: 37.7955, lng: -122.3937 },
          ],
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchedJson = (await patchRes.json()) as {
      item: {
        name: string;
        intent: string;
        flexibility: string;
        desiredSummary: string | null;
        locationId: string | null;
        displayArea: string | null;
        availableFrom: string | null;
        availableUntil: string | null;
        locations: Array<{ displayArea: string }>;
      };
    };

    expect(patchedJson.item.name).toBe('Multi-Loc Synth Updated');
    expect(patchedJson.item.intent).toBe('offer_gift');
    expect(patchedJson.item.flexibility).toBe('any');
    expect(patchedJson.item.desiredSummary).toBeNull();
    expect(patchedJson.item.locationId).toBeNull();
    expect(patchedJson.item.displayArea).toBe('Downtown Berkeley');
    expect(patchedJson.item.availableFrom).toBe('2026-12-20T00:00:00.000Z');
    expect(patchedJson.item.availableUntil).toBe('2026-12-30T00:00:00.000Z');
    expect(patchedJson.item.locations.map((l) => l.displayArea)).toEqual([
      'Downtown Berkeley',
      'Embarcadero, SF',
    ]);

    // Linked return-want also got the updated locations
    const [syncedWant] = await env.ports.db.drizzle
      .select()
      .from(items)
      .where(eq(items.id, createdJson.createdReturnWants[0].id));
    expect(syncedWant.displayArea).toBe('Downtown Berkeley');
    expect(syncedWant.locations).toHaveLength(2);
  });

  it('supports POST /api/items/bulk-locations in add and replace modes and rejects non-owners', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');

    const r1 = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          category: 'Tools & Maker',
          name: 'Bulk Test Wrench',
          description: 'Torque wrench for bike repairs.',
          locations: [{ displayArea: 'Mission District, SF', lat: 37.7599, lng: -122.4148 }],
        }),
      })
    );
    const r2 = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          intent: 'want',
          category: 'Tools & Maker',
          name: 'Bulk Test Stand',
          description: 'Bike repair stand.',
          locations: [{ displayArea: 'SoMa, SF', lat: 37.7785, lng: -122.4056 }],
        }),
      })
    );
    const id1 = ((await r1.json()) as { item: { id: string } }).item.id;
    const id2 = ((await r2.json()) as { item: { id: string } }).item.id;

    // Forbidden for Ben
    const forbidden = await env.app.fetch(
      new Request('http://localhost/api/items/bulk-locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({
          itemIds: [id1],
          mode: 'add',
          locations: [{ displayArea: 'Oakland' }],
        }),
      })
    );
    expect(forbidden.status).toBe(403);

    // Add mode appends Oakland to both without dropping existing locations
    const addRes = await env.app.fetch(
      new Request('http://localhost/api/items/bulk-locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          itemIds: [id1, id2],
          mode: 'add',
          locations: [{ displayArea: 'Temescal, Oakland', lat: 37.8342, lng: -122.2636 }],
        }),
      })
    );
    expect(addRes.status).toBe(200);
    const addJson = (await addRes.json()) as {
      updatedCount: number;
      items: Array<{ id: string; locations: Array<{ displayArea: string }> }>;
    };
    expect(addJson.updatedCount).toBe(2);
    expect(addJson.items[0].locations.map((l) => l.displayArea)).toEqual([
      'Mission District, SF',
      'Temescal, Oakland',
    ]);
    expect(addJson.items[1].locations.map((l) => l.displayArea)).toEqual([
      'SoMa, SF',
      'Temescal, Oakland',
    ]);

    // Replace mode overwrites locations on both
    const replaceRes = await env.app.fetch(
      new Request('http://localhost/api/items/bulk-locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          itemIds: [id1, id2],
          mode: 'replace',
          locations: [{ displayArea: 'Hayes Valley, SF', lat: 37.7759, lng: -122.4245 }],
        }),
      })
    );
    expect(replaceRes.status).toBe(200);
    const replaceJson = (await replaceRes.json()) as {
      items: Array<{ displayArea: string; locations: Array<{ displayArea: string }> }>;
    };
    expect(replaceJson.items[0].displayArea).toBe('Hayes Valley, SF');
    expect(replaceJson.items[0].locations).toHaveLength(1);
    expect(replaceJson.items[1].displayArea).toBe('Hayes Valley, SF');
  });

  it('matches items and filters GET /api/items by secondary location within radius', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');

    // Primary location is far (New York), secondary location is in Oakland (near Oakland query coords)
    const uniqueName = `SecondaryLoc Match Item ${Date.now()}`;
    const createRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          itemKind: 'physical',
          category: 'Electronics',
          name: uniqueName,
          description: 'Available primarily in NYC and also when visiting Oakland.',
          deliveryMethods: ['public_meetup'],
          locations: [
            { displayArea: 'Manhattan, NY', lat: 40.7831, lng: -73.9712 },
            { displayArea: 'Temescal, Oakland', lat: 37.8342, lng: -122.2636 },
          ],
        }),
      })
    );
    expect(createRes.status).toBe(201);

    // Query GET /api/items near Oakland within 5km
    const searchRes = await env.app.fetch(
      new Request(
        `http://localhost/api/items?q=${encodeURIComponent(uniqueName)}&lat=37.835&lng=-122.264&maxDistanceKm=5&sort=closest`
      )
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      items: Array<{ name: string; distanceKm: number | null }>;
    };
    expect(searchJson.items).toHaveLength(1);
    expect(searchJson.items[0].name).toBe(uniqueName);
    expect(searchJson.items[0].distanceKm).not.toBeNull();
    expect(searchJson.items[0].distanceKm!).toBeLessThan(2);

    // Verify Stage 1 matcher eligibility uses secondary location too
    const baseRecord: CandidateItemRecord = {
      id: 'item_q',
      ownerId: 'user_other',
      ownerName: 'Other',
      ownerRatingAvg: 5,
      ownerTradesCompleted: 1,
      ownerPreferences: DEFAULT_USER_PREFERENCES,
      ownerLogistics: { ...DEFAULT_LOGISTICS_PREFERENCES, locationSensitive: true, maxDistanceKm: 5 },
      intent: 'want',
      listingScope: 'specific',
      parentItemId: null,
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'not_applicable',
      status: 'available',
      category: 'Electronics',
      name: 'Query',
      description: 'Query',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 3,
      lat: 37.835,
      lng: -122.264,
      displayArea: 'Temescal, Oakland',
      locations: [{ displayArea: 'Temescal, Oakland', lat: 37.835, lng: -122.264 }],
      deliveryMethods: ['public_meetup'],
      availableFrom: null,
      availableUntil: null,
      fixedDate: null,
      logisticsNotes: null,
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: null,
      embedding: null,
      desiredEmbedding: null,
    };

    const candidateRecord: CandidateItemRecord = {
      ...baseRecord,
      id: 'item_c',
      ownerId: 'user_alice',
      intent: 'offer_trade',
      condition: 'good',
      lat: 40.7831,
      lng: -73.9712,
      displayArea: 'Manhattan, NY',
      locations: [
        { displayArea: 'Manhattan, NY', lat: 40.7831, lng: -73.9712 },
        { displayArea: 'Temescal, Oakland', lat: 37.8342, lng: -122.2636 },
      ],
    };

    const check = checkStage1Eligibility(baseRecord, candidateRecord);
    expect(check.eligible).toBe(true);
    expect(check.distanceKm).not.toBeNull();
    expect(check.distanceKm!).toBeLessThan(2);
  });
});
