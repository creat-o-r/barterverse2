import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { runGoldenBenchmark } from '../src/core/learning/golden';
import {
  evaluateOpenLabGate,
  formatOpenLabGateMarkdown,
} from '../src/core/learning/open-lab-gate';
import { BARTERVERSE_PROTOCOL_VERSION } from '../src/core/network/protocol';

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

describe('Open Collaborative Lab & Decentralized Network (barterverse/0.1)', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('serves open CORS-enabled node manifest on /.well-known/barterverse-node.json and /api/network/node', async () => {
    const wellKnownRes = await env.app.fetch(
      new Request('http://localhost/.well-known/barterverse-node.json')
    );
    expect(wellKnownRes.status).toBe(200);
    expect(wellKnownRes.headers.get('access-control-allow-origin')).toBe('*');

    const manifest = (await wellKnownRes.json()) as {
      protocolVersion: string;
      license: string;
      capabilities: string[];
      endpoints: { manifest: string; feed: string; peers: string };
      stats: { publicItems: number; activePeers: number; openProposals: number };
    };

    expect(manifest.protocolVersion).toBe(BARTERVERSE_PROTOCOL_VERSION);
    expect(manifest.license).toBe('all rights reserved');
    expect(manifest.capabilities).toContain('multi-party-cycles');
    expect(manifest.capabilities).toContain('portable-export');
    expect(manifest.capabilities).toContain('open-lab-cicd');
    expect(manifest.endpoints.feed).toBe('/api/network/feed');
    expect(manifest.stats.publicItems).toBeGreaterThan(0);

    const apiRes = await env.app.fetch(new Request('http://localhost/api/network/node'));
    expect(apiRes.status).toBe(200);
    const apiManifest = (await apiRes.json()) as { protocolVersion: string };
    expect(apiManifest.protocolVersion).toBe(BARTERVERSE_PROTOCOL_VERSION);
  });

  it('serves portable public listing envelopes on /api/network/feed without private user fields', async () => {
    const res = await env.app.fetch(new Request('http://localhost/api/network/feed?limit=10'));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');

    const body = (await res.json()) as {
      protocolVersion: string;
      items: Array<Record<string, unknown>>;
    };
    expect(body.protocolVersion).toBe(BARTERVERSE_PROTOCOL_VERSION);
    expect(body.items.length).toBeGreaterThan(0);

    const first = body.items[0]!;
    expect(first.canonicalUri).toBeTypeOf('string');
    expect(first.ownerHandle).toBeTypeOf('string');
    expect(first.email).toBeUndefined();
    expect(first.lat).toBeUndefined();
    expect(first.lng).toBeUndefined();
  });

  it('requires auth for /api/network/export/me and returns portable user data bundle', async () => {
    const unauth = await env.app.fetch(new Request('http://localhost/api/network/export/me'));
    expect(unauth.status).toBe(401);

    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const res = await env.app.fetch(
      new Request('http://localhost/api/network/export/me', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toContain('barterverse-portable-export.json');

    const bundle = (await res.json()) as {
      protocolVersion: string;
      profile: { name: string; password?: string };
      items: unknown[];
      locations: unknown[];
    };
    expect(bundle.protocolVersion).toBe(BARTERVERSE_PROTOCOL_VERSION);
    expect(bundle.profile.name).toBe('Alice Chen');
    expect(bundle.profile.password).toBeUndefined();
    expect(bundle.items.length).toBeGreaterThan(0);
  });

  it('rejects SSRF / private / non-HTTPS peer origins and allows valid HTTPS peer proposal + admin activation', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const adminCookie = await signInAndGetCookie(env.app, 'admin@barter.local', 'barter1234');

    const badOrigins = [
      'http://127.0.0.1:8080',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost:3000',
      'http://example.com',
      'https://10.0.0.5',
    ];

    for (const origin of badOrigins) {
      const badRes = await env.app.fetch(
        new Request('http://localhost/api/network/peers', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({ origin }),
        })
      );
      expect(badRes.status).toBe(400);
    }

    const createRes = await env.app.fetch(
      new Request('http://localhost/api/network/peers', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          origin: 'https://community.barterverse.invalid/some/path',
          name: 'Community Test Node',
          region: 'nz-akl',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      peer: { id: string; origin: string; status: string; name: string };
    };
    expect(createdBody.peer.origin).toBe('https://community.barterverse.invalid');
    expect(createdBody.peer.status).toBe('proposed');

    // Non-admin cannot activate peer
    const forbiddenPatch = await env.app.fetch(
      new Request(`http://localhost/api/network/peers/${createdBody.peer.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ status: 'active' }),
      })
    );
    expect(forbiddenPatch.status).toBe(403);

    // Admin activates peer
    const adminPatch = await env.app.fetch(
      new Request(`http://localhost/api/network/peers/${createdBody.peer.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ status: 'active' }),
      })
    );
    expect(adminPatch.status).toBe(200);
    const patched = (await adminPatch.json()) as { peer: { status: string } };
    expect(patched.peer.status).toBe('active');
  });

  it('supports collaborative design/test entries, vote toggling, benchmark check, and admin status updates', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');
    const adminCookie = await signInAndGetCookie(env.app, 'admin@barter.local', 'barter1234');

    const summaryRes = await env.app.fetch(
      new Request('http://localhost/api/collab/summary?runCheck=1')
    );
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      goldenFixtureCount: number;
      latestGoldenReport: { strategies: Array<{ strategyId: string }> } | null;
      gateEvaluation: { passed: boolean; fixtureCount: number; failures: string[] } | null;
      cicd?: {
        workflowUrl: string;
        stages: Array<{ id: string; label: string }>;
      };
    };
    expect(summary.goldenFixtureCount).toBeGreaterThanOrEqual(42);
    expect(summary.latestGoldenReport?.strategies.length).toBeGreaterThan(0);
    expect(summary.gateEvaluation?.passed).toBe(true);
    expect(summary.gateEvaluation?.failures).toEqual([]);
    expect(summary.cicd?.workflowUrl.endsWith('/actions/workflows/ci.yml')).toBe(true);
    expect(summary.cicd?.stages).toHaveLength(5);

    const createRes = await env.app.fetch(
      new Request('http://localhost/api/collab/entries', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          kind: 'design',
          title: 'Optional compact quick-filter presets',
          summary: 'Allow saving local filter presets without cluttering the main feed.',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      entry: { id: string; votesCount: number; votedByMe: boolean; status: string };
    };
    expect(created.entry.votesCount).toBe(1);
    expect(created.entry.votedByMe).toBe(true);
    expect(created.entry.status).toBe('open');

    // Ben upvotes -> 2, then removes vote -> 1
    const vote1 = await env.app.fetch(
      new Request(`http://localhost/api/collab/entries/${created.entry.id}/vote`, {
        method: 'POST',
        headers: { cookie: benCookie },
      })
    );
    expect(vote1.status).toBe(200);
    expect(await vote1.json()).toMatchObject({ votedByMe: true, votesCount: 2 });

    const vote2 = await env.app.fetch(
      new Request(`http://localhost/api/collab/entries/${created.entry.id}/vote`, {
        method: 'POST',
        headers: { cookie: benCookie },
      })
    );
    expect(vote2.status).toBe(200);
    expect(await vote2.json()).toMatchObject({ votedByMe: false, votesCount: 1 });

    // Non-admin cannot change status
    const nonAdminPatch = await env.app.fetch(
      new Request(`http://localhost/api/collab/entries/${created.entry.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ status: 'shipped' }),
      })
    );
    expect(nonAdminPatch.status).toBe(403);

    // Admin updates status to exploring
    const adminPatch = await env.app.fetch(
      new Request(`http://localhost/api/collab/entries/${created.entry.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ status: 'exploring' }),
      })
    );
    expect(adminPatch.status).toBe(200);
    const updated = (await adminPatch.json()) as { entry: { status: string } };
    expect(updated.entry.status).toBe('exploring');
  });

  it('evaluates Open Lab CI gate thresholds and detects synthetic regressions', async () => {
    const report = await runGoldenBenchmark({ db: env.ports.db });
    const passingEval = evaluateOpenLabGate(report);
    expect(passingEval.passed).toBe(true);
    expect(passingEval.failures).toEqual([]);
    expect(passingEval.fixtureCount).toBeGreaterThanOrEqual(42);

    const md = formatOpenLabGateMarkdown(passingEval, {
      environment: 'staging',
      gitSha: '1234567abcdef',
      protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
    });
    expect(md).toContain('**Gate:** `PASS`');
    expect(md).toContain('det_hybrid_rrf@v1');

    // Synthetic regression: low NDCG, high dealbreaker FPR, missing det_fts_rules@v1
    const failingReport = {
      ...report,
      strategies: report.strategies
        .filter((s) => s.strategyId !== 'det_fts_rules@v1')
        .map((s) =>
          s.strategyId === 'det_hybrid_rrf@v1'
            ? { ...s, ndcgAt10: 0.4, dealbreakerFalsePositiveRate: 0.35 }
            : s
        ),
    };
    const failingEval = evaluateOpenLabGate(failingReport);
    expect(failingEval.passed).toBe(false);
    expect(failingEval.failures.some((f) => f.includes('det_fts_rules@v1'))).toBe(true);
    expect(failingEval.failures.some((f) => f.includes('ndcgAt10'))).toBe(true);
    expect(failingEval.failures.some((f) => f.includes('dealbreakerFalsePositiveRate'))).toBe(true);
  });

  it('supports Growth & Roles catalog, claiming, updating, releasing, shared pool validation, and growth entries', async () => {
    const diegoCookie = await signInAndGetCookie(env.app, 'diego@barter.local', 'barter1234');
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const adminCookie = await signInAndGetCookie(env.app, 'admin@barter.local', 'barter1234');

    // 1. GET /api/collab/roles returns 6 roles, seeded claims, and only shared pools
    const rolesRes = await env.app.fetch(new Request('http://localhost/api/collab/roles'));
    expect(rolesRes.status).toBe(200);
    const rolesBody = (await rolesRes.json()) as {
      catalog: Array<{ key: string; title: string }>;
      claims: Array<{ id: string; roleKey: string; userName: string; projectId: string | null }>;
      sharedPools: Array<{ id: string; name: string }>;
    };
    expect(rolesBody.catalog).toHaveLength(6);
    expect(rolesBody.catalog.map((r) => r.title)).toEqual([
      'Pool Organizer',
      '3-Way Match Helper',
      'Gift Host',
      'Swap Story Writer',
      'Local Swap Host',
      'Community Connector',
    ]);
    expect(rolesBody.claims.some((c) => c.roleKey === 'pool_captain')).toBe(true);
    expect(rolesBody.claims.some((c) => c.roleKey === 'cycle_scout')).toBe(true);
    expect(rolesBody.sharedPools.some((p) => p.id === 'proj_studio_build')).toBe(true);
    expect(rolesBody.sharedPools.some((p) => p.id === 'proj_alice_private')).toBe(false);

    // 2. Unauthenticated claim fails with 401
    const unauthClaim = await env.app.fetch(
      new Request('http://localhost/api/collab/roles/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          roleKey: 'gift_catalyst',
          focusArea: 'Neighborhood Gift Drop',
        }),
      })
    );
    expect(unauthClaim.status).toBe(401);

    // 3. Linking a private project fails with 400
    const privatePoolClaim = await env.app.fetch(
      new Request('http://localhost/api/collab/roles/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({
          roleKey: 'gift_catalyst',
          focusArea: 'Private Pool Attempt',
          projectId: 'proj_alice_private',
        }),
      })
    );
    expect(privatePoolClaim.status).toBe(400);

    // 4. Diego claims gift_catalyst linked to shared pool proj_studio_build -> 201
    const claimRes = await env.app.fetch(
      new Request('http://localhost/api/collab/roles/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({
          roleKey: 'gift_catalyst',
          focusArea: 'Mission Audio & Cable Gifts',
          commitmentNote: 'Dropping 3 studio cables and 2 design critiques.',
          projectId: 'proj_studio_build',
        }),
      })
    );
    expect(claimRes.status).toBe(201);
    const createdClaim = (await claimRes.json()) as {
      claim: { id: string; roleKey: string; projectName: string | null; status: string };
    };
    expect(createdClaim.claim.roleKey).toBe('gift_catalyst');
    expect(createdClaim.claim.projectName).toBeTruthy();
    expect(createdClaim.claim.status).toBe('active');

    // 5. Upserting same (roleKey, user) updates existing claim -> 200
    const upsertRes = await env.app.fetch(
      new Request('http://localhost/api/collab/roles/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({
          roleKey: 'gift_catalyst',
          focusArea: 'Mission & Hayes Gift Pool',
          commitmentNote: 'Updated weekly cadence',
          projectId: 'proj_studio_build',
        }),
      })
    );
    expect(upsertRes.status).toBe(200);
    const upserted = (await upsertRes.json()) as {
      claim: { id: string; focusArea: string };
    };
    expect(upserted.claim.id).toBe(createdClaim.claim.id);
    expect(upserted.claim.focusArea).toBe('Mission & Hayes Gift Pool');

    // 6. Non-owner non-admin cannot PATCH or DELETE Diego's claim
    const forbiddenPatch = await env.app.fetch(
      new Request(`http://localhost/api/collab/roles/claims/${createdClaim.claim.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ status: 'completed' }),
      })
    );
    expect(forbiddenPatch.status).toBe(403);

    const forbiddenDelete = await env.app.fetch(
      new Request(`http://localhost/api/collab/roles/claims/${createdClaim.claim.id}`, {
        method: 'DELETE',
        headers: { cookie: aliceCookie },
      })
    );
    expect(forbiddenDelete.status).toBe(403);

    // 7. Diego marks milestone completed -> 200
    const completeRes = await env.app.fetch(
      new Request(`http://localhost/api/collab/roles/claims/${createdClaim.claim.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({ status: 'completed' }),
      })
    );
    expect(completeRes.status).toBe(200);
    const completedJson = (await completeRes.json()) as { claim: { status: string } };
    expect(completedJson.claim.status).toBe('completed');

    // 8. Admin or owner can release claim -> 200
    const releaseRes = await env.app.fetch(
      new Request(`http://localhost/api/collab/roles/claims/${createdClaim.claim.id}`, {
        method: 'DELETE',
        headers: { cookie: diegoCookie },
      })
    );
    expect(releaseRes.status).toBe(200);
    expect(await releaseRes.json()).toMatchObject({ ok: true, id: createdClaim.claim.id });

    // 9. Admin moderation can remove a claim as well (create then admin delete)
    const tempClaimRes = await env.app.fetch(
      new Request('http://localhost/api/collab/roles/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({
          roleKey: 'campus_host',
          focusArea: 'SF Weekend Swap Sprint',
        }),
      })
    );
    expect(tempClaimRes.status).toBe(201);
    const tempClaim = (await tempClaimRes.json()) as { claim: { id: string } };
    const adminDelete = await env.app.fetch(
      new Request(`http://localhost/api/collab/roles/claims/${tempClaim.claim.id}`, {
        method: 'DELETE',
        headers: { cookie: adminCookie },
      })
    );
    expect(adminDelete.status).toBe(200);

    // 10. Growth entries appear in /api/collab/summary byKind.growth & growthPulse
    const growthEntryRes = await env.app.fetch(
      new Request('http://localhost/api/collab/entries', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({
          kind: 'growth',
          title: 'Guitar Pedal 48h Swap Sprint',
          summary: 'Seed 12 guitar pedals with return-wants to trigger 3-way swaps.',
        }),
      })
    );
    expect(growthEntryRes.status).toBe(201);

    const updatedSummaryRes = await env.app.fetch(
      new Request('http://localhost/api/collab/summary')
    );
    expect(updatedSummaryRes.status).toBe(200);
    const updatedSummary = (await updatedSummaryRes.json()) as {
      byKind: { growth: number };
      growthPulse: {
        availableItems: number;
        sharedPools: number;
        activeRoleClaims: number;
      };
    };
    expect(updatedSummary.byKind.growth).toBeGreaterThanOrEqual(2);
    expect(updatedSummary.growthPulse.availableItems).toBeGreaterThan(0);
    expect(updatedSummary.growthPulse.sharedPools).toBeGreaterThan(0);
    expect(updatedSummary.growthPulse.activeRoleClaims).toBeGreaterThanOrEqual(2);
  });
});
