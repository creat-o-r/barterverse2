import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { embedTextDeterministic } from '../src/core/ai/embeddings';
import { runGoldenBenchmark } from '../src/core/learning/golden';
import { findCyclesForItem } from '../src/core/matchers/cycles';
import { findMatchesForItem, rerankItemMatches } from '../src/core/matchers/registry';
import type { PlatformAIPort } from '../src/core/ports';
import { items, matchEdges, userBlocks } from '../src/db/schema';
import { GOLDEN_FIXTURES } from './golden/fixtures';

describe('Golden Benchmark, Matchers, & 3-Way Cycle Solver', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('seeds at least 42 Golden Benchmark fixtures and passes deterministic strategies', async () => {
    expect(GOLDEN_FIXTURES.length).toBeGreaterThanOrEqual(42);

    const report = await runGoldenBenchmark({
      db: env.ports.db,
      strategyIds: ['det_fts_rules@v1', 'det_hybrid_rrf@v1'],
    });

    expect(report.strategies).toHaveLength(2);
    for (const strat of report.strategies) {
      expect(strat.ndcgAt10).toBeGreaterThanOrEqual(0.75);
      expect(strat.cyclePrecision).toBeGreaterThanOrEqual(0.9);
      expect(strat.dealbreakerFalsePositiveRate).toBeLessThanOrEqual(0.15);
    }

    // Verify specific Golden categories pass explicitly
    const byId = new Map(report.fixtureDetails.map((f) => [f.fixtureId, f]));
    const giftCase = Array.from(byId.values()).find((f) => f.category === 'gift_override');
    expect(giftCase?.resultsByStrategy['det_hybrid_rrf@v1']?.passed).toBe(true);
    expect(giftCase?.resultsByStrategy['det_hybrid_rrf@v1']?.topScore).toBeGreaterThanOrEqual(0.9);

    const digitalCase = Array.from(byId.values()).find((f) => f.category === 'digital_bypass');
    expect(digitalCase?.resultsByStrategy['det_hybrid_rrf@v1']?.passed).toBe(true);

    const blockCase = Array.from(byId.values()).find((f) => f.category === 'block_guard');
    expect(blockCase?.resultsByStrategy['det_hybrid_rrf@v1']?.passed).toBe(true);

    const temporalCase = Array.from(byId.values()).find((f) => f.category === 'temporal_guard');
    expect(temporalCase?.resultsByStrategy['det_hybrid_rrf@v1']?.passed).toBe(true);
  });

  it('discovers the seeded 3-way barter cycle (Alice -> Chloe -> Ben -> Alice) and rejects lopsided drift', async () => {
    const res = await findMatchesForItem(env.ports, 'item_alice_lens', {
      viewerUserId: 'user_alice',
      strategyId: 'det_hybrid_rrf@v1',
    });

    expect(res.cycles.length).toBeGreaterThanOrEqual(1);
    const threeWay = res.cycles.find((c) => c.depth === 3);
    expect(threeWay).toBeDefined();
    expect(threeWay!.minHopFairness).toBeGreaterThanOrEqual(0.55);
    expect(threeWay!.combinedProbability).toBeGreaterThan(0);

    const hopUsers = threeWay!.hops.map((h) => `${h.fromUserId}->${h.toUserId}`);
    expect(hopUsers).toContain('user_alice->user_chloe');
    expect(hopUsers).toContain('user_chloe->user_ben');
    expect(hopUsers).toContain('user_ben->user_alice');

    // Now test value-bleed rejection: temporarily insert a tier-5 -> tier-1 edge and confirm cycle solver rejects it
    const now = new Date();
    await env.ports.db.drizzle
      .insert(items)
      .values([
        {
          id: 'item_drift_offer',
          ownerId: 'user_diego',
          intent: 'offer_trade',
          itemKind: 'physical',
          flexibility: 'category',
          condition: 'new',
          status: 'available',
          category: 'Photography',
          name: 'Leica M11 Body',
          description: 'High value tier 5 rangefinder camera.',
          estimatedValueTier: 5,
          lat: 37.7759,
          lng: -122.4245,
          deliveryMethods: ['public_meetup'],
          embedding: embedTextDeterministic('Leica M11 Body camera'),
        },
        {
          id: 'item_drift_want',
          ownerId: 'user_ben',
          intent: 'want',
          itemKind: 'physical',
          flexibility: 'category',
          condition: 'not_applicable',
          status: 'available',
          category: 'Music',
          name: 'Patch Cable Pack',
          description: 'Simple tier 1 patch cables.',
          estimatedValueTier: 1,
          lat: 37.8342,
          lng: -122.2636,
          deliveryMethods: ['public_meetup'],
          embedding: embedTextDeterministic('Patch Cable Pack'),
        },
      ])
      .onConflictDoNothing();

    await env.ports.db.drizzle
      .insert(matchEdges)
      .values({
        fromItemId: 'item_drift_offer',
        toItemId: 'item_drift_want',
        fromUserId: 'user_diego',
        toUserId: 'user_ben',
        strategyId: 'det_hybrid_rrf@v1',
        strategyVersion: '1.0',
        pFulfill: 0.9,
        pLogistics: 0.9,
        pFairness: 0.2,
        pSynergy: 0.7,
        calibratedScore: 0.8,
        dealbreakers: [],
        updatedAt: now,
      })
      .onConflictDoNothing();

    const driftCycles = await findCyclesForItem(env.ports.db, 'item_drift_offer', {
      viewerUserId: 'user_diego',
      maxDepth: 3,
    });
    expect(driftCycles.filter((c) => c.hops.some((h) => h.item.id === 'item_drift_offer'))).toHaveLength(0);
  });

  it('enforces bidirectional user blocks and digital distance bypass in live SQL Stage 1', async () => {
    // Block between Alice and Diego should remove Diego's sofa from Alice's couch want matches
    await env.ports.db.drizzle
      .insert(userBlocks)
      .values({
        blockerUserId: 'user_diego',
        blockedUserId: 'user_alice',
        reason: 'Test block',
      })
      .onConflictDoNothing();

    const blockedMatches = await findMatchesForItem(env.ports, 'item_alice_want_couch', {
      viewerUserId: 'user_alice',
      strategyId: 'det_hybrid_rrf@v1',
    });
    expect(blockedMatches.matches.some((m) => m.candidateItem.ownerId === 'user_diego')).toBe(false);

    // Clean up block
    await env.ports.db.drizzle.delete(userBlocks).where(eq(userBlocks.blockedUserId, 'user_alice'));

    // Digital item 5000 km away must still match local remote want
    await env.ports.db.drizzle
      .insert(items)
      .values([
        {
          id: 'item_digital_want_ny',
          ownerId: 'user_alice',
          intent: 'want',
          itemKind: 'digital',
          flexibility: 'category',
          condition: 'not_applicable',
          status: 'available',
          category: 'Software',
          name: 'Figma Design System UI Kit',
          description: 'Digital Figma component library delivered online.',
          estimatedValueTier: 2,
          lat: 40.7128,
          lng: -74.006,
          deliveryMethods: ['digital'],
          embedding: embedTextDeterministic('Figma Design System UI Kit digital component library'),
        },
        {
          id: 'item_digital_offer_tokyo',
          ownerId: 'user_chloe',
          intent: 'offer_trade',
          itemKind: 'digital',
          flexibility: 'category',
          condition: 'not_applicable',
          status: 'available',
          category: 'Software',
          name: 'Pro Figma Design System UI Kit License',
          description: 'Instant digital transfer of complete Figma UI kit.',
          estimatedValueTier: 2,
          lat: 35.6762,
          lng: 139.6503,
          deliveryMethods: ['digital'],
          embedding: embedTextDeterministic('Pro Figma Design System UI Kit License digital transfer'),
        },
      ])
      .onConflictDoNothing();

    const digitalRes = await findMatchesForItem(env.ports, 'item_digital_want_ny', {
      viewerUserId: 'user_alice',
      strategyId: 'det_hybrid_rrf@v1',
    });
    expect(digitalRes.matches.some((m) => m.candidateItem.id === 'item_digital_offer_tokyo')).toBe(true);
  });

  it('runs fast_llm_edge@v1 and frontier_bundle@v1 with mock AI returning dealbreakers and valid bundleAdjustment IDs', async () => {
    const mockAi: PlatformAIPort = {
      providerName: 'mock-frontier',
      isAvailable: () => true,
      async embed(texts) {
        return texts.map(embedTextDeterministic);
      },
      async completeJSON<T>(opts: { prompt: string }) {
        const parsed = JSON.parse(opts.prompt) as {
          candidates?: Array<{ id: string }>;
        };
        const cands = parsed.candidates ?? [];
        const results = cands.map((c) => {
          if (c.id === 'item_ben_ipad_cracked') {
            return {
              id: c.id,
              p_fulfill: 0.08,
              p_logistics: 0.85,
              p_fairness: 0.65,
              p_synergy: 0.1,
              dealbreakers: ['Cracked screen violates "NO cracked screens"'],
              rationale: 'Screen is cracked while buyer explicitly excluded cracked screens.',
              bundleAdjustment: null,
            };
          }
          return {
            id: c.id,
            p_fulfill: 0.91,
            p_logistics: 0.9,
            p_fairness: 0.88,
            p_synergy: 0.72,
            dealbreakers: [],
            rationale: 'Strong functional fit.',
            // Include 1 valid available ID from Ben + 1 hallucinated ID to verify filtering!
            bundleAdjustment: {
              addItemIds: ['item_ben_wiring', 'hallucinated_nonexistent_id'],
              note: 'Add Ben wiring service to balance trade.',
            },
          };
        });
        return { results } as unknown as T;
      },
    };

    const llmEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      ai: mockAi,
    });

    try {
      const fastRes = await rerankItemMatches(
        llmEnv.ports,
        'item_diego_want_ipad',
        'user_diego',
        'fast_llm_edge@v1'
      );
      const cracked = fastRes.matches.find((m) => m.candidateItem.id === 'item_ben_ipad_cracked');
      if (cracked) {
        expect(cracked.signals.dealbreakers.length).toBeGreaterThan(0);
        expect(cracked.finalScore).toBeLessThan(0.5);
      }

      const frontierRes = await rerankItemMatches(
        llmEnv.ports,
        'item_chloe_want_lens',
        'user_chloe',
        'frontier_bundle@v1'
      );
      const lensMatch = frontierRes.matches.find((m) => m.candidateItem.id === 'item_alice_lens');
      expect(lensMatch).toBeDefined();
      expect(lensMatch!.strategyId).toBe('frontier_bundle@v1');
      // Hallucinated ID must be stripped if bundleAdjustment checked against real DB items
      if (lensMatch!.signals.bundleAdjustment) {
        expect(lensMatch!.signals.bundleAdjustment.addItemIds).not.toContain(
          'hallucinated_nonexistent_id'
        );
      }
    } finally {
      await llmEnv.close();
    }
  });
});
