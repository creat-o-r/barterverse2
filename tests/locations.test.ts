import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import {
  formatApproxCoords,
  mergePlaceSuggestions,
  parseCoordinateInput,
  roundPrivacyCoords,
  searchCuratedPlaces,
} from '../src/client/lib/locations';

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

describe('Location Helpers & User Location APIs', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      environment: 'test',
    });
  });

  afterAll(async () => {
    await env.close();
  });

  it('parses decimal pairs, cardinal directions, Google Maps URLs, and OpenStreetMap URLs', () => {
    expect(parseCoordinateInput('37.7749, -122.4194')).toEqual({
      lat: 37.7749,
      lng: -122.4194,
    });
    expect(parseCoordinateInput('(-36.8485  174.7633)')).toEqual({
      lat: -36.8485,
      lng: 174.7633,
    });
    expect(parseCoordinateInput('37.7749° N, 122.4194° W')).toEqual({
      lat: 37.7749,
      lng: -122.4194,
    });
    expect(
      parseCoordinateInput('https://www.google.com/maps/@-33.8688,151.2093,14z')
    ).toEqual({
      lat: -33.8688,
      lng: 151.2093,
    });
    expect(
      parseCoordinateInput('https://www.google.com/maps?q=40.7128,-74.0060')
    ).toEqual({
      lat: 40.7128,
      lng: -74.006,
    });
    expect(
      parseCoordinateInput('https://www.openstreetmap.org/#map=13/51.5072/-0.1276')
    ).toEqual({
      lat: 51.5072,
      lng: -0.1276,
    });

    expect(parseCoordinateInput('95.1, 10.0')).toBeNull();
    expect(parseCoordinateInput('37.7, -181.2')).toBeNull();
    expect(parseCoordinateInput('not coordinates')).toBeNull();
  });

  it('rounds GPS coordinates for neighborhood privacy and formats display strings cleanly', () => {
    expect(roundPrivacyCoords(37.774929, -122.419416, 2)).toEqual({
      lat: 37.77,
      lng: -122.42,
    });
    expect(formatApproxCoords(-36.8485, 174.7633)).toBe('36.85°S, 174.76°E');
  });

  it('searches curated cities/neighborhoods and deduplicates merged suggestions', () => {
    const auckland = searchCuratedPlaces('auck');
    expect(auckland.length).toBeGreaterThanOrEqual(1);
    expect(auckland[0]?.displayArea).toBe('Auckland, NZ');

    const sf = searchCuratedPlaces('mission san');
    expect(sf.some((p) => p.displayArea === 'Mission District, SF')).toBe(true);

    const merged = mergePlaceSuggestions(auckland, [
      {
        displayArea: 'Auckland Central',
        subtitle: 'Auckland, New Zealand',
        lat: -36.8485,
        lng: 174.7633,
        source: 'geocoder',
      },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.source).toBe('geocoder');
  });

  it('creates, updates default flag via PATCH /api/me/locations/:id, and validates lookup routes', async () => {
    const cookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');

    const firstRes = await env.app.fetch(
      new Request('http://localhost/api/me/locations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          label: 'Studio North',
          displayArea: 'Auckland, NZ',
          lat: -36.8485,
          lng: 174.7633,
          isDefault: false,
        }),
      })
    );
    expect(firstRes.status).toBe(201);
    const { location: createdLoc } = (await firstRes.json()) as {
      location: { id: string; isDefault: boolean; label: string };
    };
    expect(createdLoc.label).toBe('Studio North');
    expect(createdLoc.isDefault).toBe(false);

    const patchRes = await env.app.fetch(
      new Request(`http://localhost/api/me/locations/${createdLoc.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ isDefault: true }),
      })
    );
    expect(patchRes.status).toBe(200);
    const { location: patchedLoc } = (await patchRes.json()) as {
      location: { id: string; isDefault: boolean };
    };
    expect(patchedLoc.isDefault).toBe(true);

    const listRes = await env.app.fetch(
      new Request('http://localhost/api/me/locations', {
        headers: { cookie },
      })
    );
    expect(listRes.status).toBe(200);
    const { locations } = (await listRes.json()) as {
      locations: Array<{ id: string; isDefault: boolean }>;
    };
    const defaultLocations = locations.filter((l) => l.isDefault);
    expect(defaultLocations).toHaveLength(1);
    expect(defaultLocations[0]?.id).toBe(createdLoc.id);

    const shortSearch = await env.app.fetch(
      new Request('http://localhost/api/locations/search?q=a')
    );
    expect(shortSearch.status).toBe(200);
    expect(await shortSearch.json()).toEqual({ results: [] });

    const invalidReverse = await env.app.fetch(
      new Request('http://localhost/api/locations/reverse?lat=999&lng=0')
    );
    expect(invalidReverse.status).toBe(400);

    const validReverse = await env.app.fetch(
      new Request('http://localhost/api/locations/reverse?lat=37.77&lng=-122.42')
    );
    expect(validReverse.status).toBe(200);
    const reversed = (await validReverse.json()) as {
      displayArea: string;
      lat: number;
      lng: number;
    };
    expect(reversed.displayArea).toBe('My Neighborhood');
    expect(reversed.lat).toBe(37.77);
  });
});
