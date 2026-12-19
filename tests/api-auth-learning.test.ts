import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { createAuth, generateTraderAlias } from '../src/core/auth';
import { matchEdges, matchImpressions, matchOutcomes, userMatchOverrides } from '../src/db/schema';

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

describe('Auth, OG Injection, BYO-AI Override Isolation, & 3-Loop Learning Engine', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('signs up a user with scryptSync, verifies email in dev mode, and injects XSS-escaped OG tags on /items/:id', async () => {
    const signupRes = await env.app.fetch(
      new Request('http://localhost/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Test Trader',
          email: 'newtrader@barter.local',
          password: 'securepassword123',
        }),
      })
    );
    expect(signupRes.status).toBe(200);
    const cookie = (signupRes.headers.get('set-cookie') ?? '').split(';')[0];
    expect(cookie).toContain('better-auth.session_token');

    const verifyRes = await env.app.fetch(
      new Request('http://localhost/api/me/verify-dev', {
        method: 'POST',
        headers: { cookie },
      })
    );
    expect(verifyRes.status).toBe(200);

    // Create item with HTML meta injection attempt in title/description
    const itemRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          itemKind: 'physical',
          flexibility: 'category',
          condition: 'good',
          category: 'Electronics',
          name: 'Synth <script>alert(1)</script> & Amp',
          description: 'Clean "analog" synth',
          deliveryMethods: ['public_meetup'],
        }),
      })
    );
    expect(itemRes.status).toBe(201);
    const itemBody = (await itemRes.json()) as { item: { id: string } };

    const ogRes = await env.app.fetch(
      new Request(`http://localhost/items/${itemBody.item.id}`, {
        headers: { accept: 'text/html' },
      })
    );
    expect(ogRes.status).toBe(200);
    const html = await ogRes.text();
    expect(html).toContain('<meta property="og:title"');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('isolates client BYO-AI user_match_overrides per viewer without polluting global match_edges', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');

    // Alice records a personal BYO-AI override on Diego's sofa -> Alice's couch want
    const overrideRes = await env.app.fetch(
      new Request('http://localhost/api/matches/user-override', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          fromItemId: 'item_diego_sofa',
          toItemId: 'item_alice_want_couch',
          strategyId: 'user_byo_oauth@v1',
          signals: {
            p_fulfill: 0.99,
            p_logistics: 0.95,
            p_fairness: 0.98,
            p_synergy: 0.9,
            calibrated_score: 0.97,
            dealbreakers: [],
            rationale: 'Personal Claude BYO-AI evaluation',
          },
        }),
      })
    );
    expect(overrideRes.status).toBe(200);

    // Alice sees her personal override when querying matches
    const aliceMatchRes = await env.app.fetch(
      new Request('http://localhost/api/matches/item_alice_want_couch', {
        headers: { cookie: aliceCookie },
      })
    );
    expect(aliceMatchRes.status).toBe(200);
    const aliceJson = (await aliceMatchRes.json()) as {
      matches: Array<{ candidateItem: { id: string }; source: string; finalScore: number }>;
    };
    const sofaForAlice = aliceJson.matches.find((m) => m.candidateItem.id === 'item_diego_sofa');
    expect(sofaForAlice).toBeDefined();
    expect(sofaForAlice!.source).toBe('user_override');

    // Global match_edges must NOT be overwritten by Alice's client override
    const [globalEdge] = await env.ports.db.drizzle
      .select()
      .from(matchEdges)
      .where(
        and(
          eq(matchEdges.fromItemId, 'item_diego_sofa'),
          eq(matchEdges.toItemId, 'item_alice_want_couch')
        )
      );
    expect(globalEdge?.strategyId).not.toBe('user_byo_oauth@v1');

    // Ben querying the same item does NOT get Alice's personal override
    const benMatchRes = await env.app.fetch(
      new Request('http://localhost/api/matches/item_alice_want_couch', {
        headers: { cookie: benCookie },
      })
    );
    const benJson = (await benMatchRes.json()) as {
      matches: Array<{ candidateItem: { id: string }; source: string }>;
    };
    const sofaForBen = benJson.matches.find((m) => m.candidateItem.id === 'item_diego_sofa');
    expect(sofaForBen?.source).not.toBe('user_override');

    // Verify override row exists only for Alice
    const overrides = await env.ports.db.drizzle.select().from(userMatchOverrides);
    expect(overrides).toHaveLength(1);
    expect(overrides[0].userId).toBe('user_alice');
  });

  it('supports Team-Draft Interleaving, diagnostic outcomes, Frontier Judge audits, Golden promotion, and Weight Fitting + Rollback', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const adminCookie = await signInAndGetCookie(env.app, 'admin@barter.local', 'barter1234');

    // 1. Interleave det_hybrid_rrf@v1 vs det_fts_rules@v1
    const interleaveRes = await env.app.fetch(
      new Request(
        'http://localhost/api/matches/item_alice_want_couch?mode=interleave&strategy=det_hybrid_rrf@v1&compareWith=det_fts_rules@v1',
        { headers: { cookie: aliceCookie } }
      )
    );
    expect(interleaveRes.status).toBe(200);
    const interleaveJson = (await interleaveRes.json()) as {
      matches: Array<{ impressionId?: string; strategyId: string }>;
    };
    expect(interleaveJson.matches.length).toBeGreaterThan(0);
    const impId = interleaveJson.matches[0].impressionId;
    expect(impId).toBeTruthy();

    // 2. Record dense behavioral outcomes
    const outcomeRes = await env.app.fetch(
      new Request('http://localhost/api/matches/outcomes', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          impressionId: impId,
          eventType: 'offer_accepted',
        }),
      })
    );
    expect(outcomeRes.status).toBe(200);

    // Also query Diego's iPad want so an impression exists for Judge sampling
    await env.app.fetch(
      new Request('http://localhost/api/matches/item_diego_want_ipad?minScore=0.1', {
        headers: { cookie: aliceCookie },
      })
    );

    // 3. Admin runs Frontier Judge sample
    const judgeRes = await env.app.fetch(
      new Request('http://localhost/api/admin/learning/judge-sample', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ limit: 5 }),
      })
    );
    expect(judgeRes.status).toBe(200);
    const judgeJson = (await judgeRes.json()) as {
      judgedCount: number;
      audited: Array<{ outcomeId: string }>;
    };
    expect(judgeJson.judgedCount).toBeGreaterThan(0);

    // 4. Promote an audited outcome to Golden Fixture
    const promoteRes = await env.app.fetch(
      new Request('http://localhost/api/admin/learning/promote-golden', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ outcomeId: judgeJson.audited[0].outcomeId }),
      })
    );
    expect(promoteRes.status).toBe(200);

    // 5. Admin runs Loop C weight & PAVA calibration fitter -> approves -> rolls back
    const fitRes = await env.app.fetch(
      new Request('http://localhost/api/admin/learning/fit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ targetStrategyId: 'learned_ltr@v1' }),
      })
    );
    expect(fitRes.status).toBe(200);
    const fitJson = (await fitRes.json()) as {
      proposal: { id: string; goldenRegressions: number; status: string };
    };
    expect(fitJson.proposal.id).toBeTruthy();
    expect(fitJson.proposal.status).toBe('pending');
    expect(typeof fitJson.proposal.goldenRegressions).toBe('number');

    const approveRes = await env.app.fetch(
      new Request(`http://localhost/api/admin/learning/proposals/${fitJson.proposal.id}/approve`, {
        method: 'POST',
        headers: { cookie: adminCookie },
      })
    );
    expect(approveRes.status).toBe(200);

    const rollbackRes = await env.app.fetch(
      new Request(`http://localhost/api/admin/learning/proposals/${fitJson.proposal.id}/rollback`, {
        method: 'POST',
        headers: { cookie: adminCookie },
      })
    );
    expect(rollbackRes.status).toBe(200);

    // Sanity check telemetry rows exist
    const imps = await env.ports.db.drizzle.select().from(matchImpressions);
    const outs = await env.ports.db.drizzle.select().from(matchOutcomes);
    expect(imps.length).toBeGreaterThan(0);
    expect(outs.length).toBeGreaterThan(0);
  });

  it('hides demo quick-login and auto-verifies email in production when no mailer is configured', async () => {
    const prodEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: false,
      isDev: false,
      environment: 'production',
      emailDeliveryConfigured: false,
    });

    try {
      const healthRes = await prodEnv.app.fetch(new Request('http://localhost/api/health'));
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as {
        environment: string;
        gitSha: string | null;
        demoLoginEnabled: boolean;
        emailDeliveryConfigured: boolean;
      };
      expect(health.environment).toBe('production');
      expect(health.gitSha).toBeNull();
      expect(health.demoLoginEnabled).toBe(false);
      expect(health.emailDeliveryConfigured).toBe(false);

      const signupRes = await prodEnv.app.fetch(
        new Request('http://localhost/api/auth/sign-up/email', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'Prod Trader',
            email: 'prodtrader@example.com',
            password: 'securepassword123',
          }),
        })
      );
      expect(signupRes.status).toBe(200);
      const cookie = (signupRes.headers.get('set-cookie') ?? '').split(';')[0];

      const meRes = await prodEnv.app.fetch(
        new Request('http://localhost/api/me', { headers: { cookie } })
      );
      expect(meRes.status).toBe(200);
      const meBody = (await meRes.json()) as { user: { emailVerified: boolean } };
      expect(meBody.user.emailVerified).toBe(true);
    } finally {
      await prodEnv.close();
    }
  });

  it('generates pseudonymous trader aliases and blocks real names/avatars in Google OAuth', () => {
    const aliasPattern = /^[A-Z][a-z]+[A-Z][a-z]+-\d{2}$/;

    const a1 = generateTraderAlias('google-sub-123');
    const a2 = generateTraderAlias('google-sub-123');
    const b1 = generateTraderAlias('google-sub-456');
    const randomAlias = generateTraderAlias();

    expect(a1).toMatch(aliasPattern);
    expect(a1).toBe(a2);
    expect(b1).toMatch(aliasPattern);
    expect(b1).not.toBe(a1);
    expect(randomAlias).toMatch(aliasPattern);

    const mockAuth = createAuth({
      ...env.ports,
      googleClientId: 'mock-client-id',
      googleClientSecret: 'mock-client-secret',
    });

    const googleConfig = mockAuth.options.socialProviders?.google;
    expect(googleConfig).toBeDefined();
    expect(googleConfig?.disableDefaultScope).toBe(true);
    expect(googleConfig?.scope).toEqual(['openid', 'email']);

    const mapped = googleConfig?.mapProfileToUser?.({
      sub: 'google-sub-123',
      name: 'Jane Realname',
      given_name: 'Jane',
      family_name: 'Realname',
      email: 'jane@example.com',
      email_verified: true,
      picture: 'https://example.com/pic.jpg',
      aud: '',
      azp: '',
      exp: 0,
      iat: 0,
      iss: '',
      jti: '',
    });

    expect(mapped).toBeDefined();
    const mappedRecord = mapped as { name?: string; image?: string };
    expect(mappedRecord.name).toMatch(aliasPattern);
    expect(mappedRecord.name).not.toContain('Jane');
    expect(mappedRecord.name).not.toContain('Realname');
    expect(mappedRecord.image).toBeUndefined();
  });

  it('accepts alias updates via PATCH /api/me and reflects them on GET /api/me', async () => {
    const signupRes = await env.app.fetch(
      new Request('http://localhost/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'InitialAlias-11',
          email: 'aliasupdate@barter.local',
          password: 'securepassword123',
        }),
      })
    );
    expect(signupRes.status).toBe(200);
    const cookie = (signupRes.headers.get('set-cookie') ?? '').split(';')[0];

    const patchRes = await env.app.fetch(
      new Request('http://localhost/api/me', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ alias: 'CedarFox-77' }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as { user: { name: string } };
    expect(patchBody.user.name).toBe('CedarFox-77');

    const meRes = await env.app.fetch(
      new Request('http://localhost/api/me', { headers: { cookie } })
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { user: { name: string } };
    expect(meBody.user.name).toBe('CedarFox-77');
  });
});
