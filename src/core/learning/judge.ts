import { desc, eq, inArray } from 'drizzle-orm';
import { goldenFixtures, items, matchImpressions, matchOutcomes } from '../../db/schema';
import type { GoldenFixture, GoldenFixtureItemSpec } from '../domain/types';
import { loadCandidateItemById, type CandidateItemRecord } from '../matchers/stage1-2';
import { computeRawFeaturesAndDealbreakers, detHybridRrfStrategy } from '../matchers/strategies';
import type { AppPorts, DrizzleDb } from '../ports';

function candidateToFixtureSpec(rec: CandidateItemRecord): GoldenFixtureItemSpec {
  return {
    id: rec.id,
    ownerId: rec.ownerId,
    intent: rec.intent,
    listingScope: rec.listingScope,
    parentItemId: rec.parentItemId,
    itemKind: rec.itemKind,
    flexibility: rec.flexibility,
    condition: rec.condition,
    category: rec.category,
    name: rec.name,
    description: rec.description,
    specifications: rec.specifications,
    estimatedValueTier: rec.estimatedValueTier,
    lat: rec.lat,
    lng: rec.lng,
    deliveryMethods: rec.deliveryMethods,
    availableFrom: rec.availableFrom,
    availableUntil: rec.availableUntil,
    fixedDate: rec.fixedDate,
    desiredSummary: rec.desiredSummary ?? undefined,
    desiredCategories: rec.desiredCategories,
  };
}

interface JudgeLLMOutput {
  score: number;
  notes: string;
  categoryHint?: 'negation_trap' | 'spec_mismatch' | 'value_parity';
}

export async function runFrontierJudgeSample(
  ports: AppPorts,
  opts?: { sampleSize?: number }
): Promise<{
  judgedCount: number;
  disagreementsFlagged: number;
  results: Array<{
    impressionId: string;
    outcomeId: string;
    judgeScore: number;
    strategyScore: number;
    disagreement: boolean;
    notes: string;
  }>;
}> {
  const db = ports.db.drizzle;
  const sampleSize = Math.min(30, Math.max(1, opts?.sampleSize ?? 8));

  const recentImpressions = await db
    .select()
    .from(matchImpressions)
    .orderBy(desc(matchImpressions.createdAt))
    .limit(sampleSize * 4);

  if (recentImpressions.length === 0) {
    return { judgedCount: 0, disagreementsFlagged: 0, results: [] };
  }

  const impIds = recentImpressions.map((i) => i.id);
  const existingJudgements = await db
    .select({ impressionId: matchOutcomes.impressionId })
    .from(matchOutcomes)
    .where(inArray(matchOutcomes.impressionId, impIds));

  const judgedSet = new Set(existingJudgements.map((j) => j.impressionId));
  const candidatesToJudge = recentImpressions
    .filter((i) => i.candidateItemId && !judgedSet.has(i.id))
    .slice(0, sampleSize);

  const results: Array<{
    impressionId: string;
    outcomeId: string;
    judgeScore: number;
    strategyScore: number;
    disagreement: boolean;
    notes: string;
  }> = [];
  let disagreementsFlagged = 0;

  for (const imp of candidatesToJudge) {
    if (!imp.candidateItemId) continue;
    const queryRec = await loadCandidateItemById(ports.db, imp.queryItemId);
    const candRec = await loadCandidateItemById(ports.db, imp.candidateItemId);
    if (!queryRec || !candRec) continue;

    const supplyItem = queryRec.intent === 'want' ? candRec : queryRec;
    const demandItem = supplyItem.id === candRec.id ? queryRec : candRec;

    const { rawFeatures, dealbreakers } = computeRawFeaturesAndDealbreakers({
      supplyItem,
      demandItem,
      distanceKm: null,
    });
    const [detScored] = await detHybridRrfStrategy.scoreBatch({
      pairs: [{ supplyItem, demandItem, distanceKm: null }],
    });

    let judgeScore = 2;
    let judgeNotes = '';

    if (ports.ai.isAvailable()) {
      const llm = await ports.ai.completeJSON<JudgeLLMOutput>({
        tier: 'frontier',
        system:
          'You are an impartial Frontier Judge auditing a barter match. Grade on 0..3: 0=broken spec or negation violation, 1=unfair value parity or poor fit, 2=plausible swap, 3=strong swap.',
        prompt: JSON.stringify({
          supply: {
            name: supplyItem.name,
            category: supplyItem.category,
            condition: supplyItem.condition,
            valueTier: supplyItem.estimatedValueTier,
            specs: supplyItem.specifications,
            description: supplyItem.description,
          },
          demand: {
            name: demandItem.name,
            category: demandItem.category,
            valueTier: demandItem.estimatedValueTier,
            specs: demandItem.specifications,
            description: demandItem.description,
            desiredSummary: demandItem.desiredSummary,
          },
          strategyScore: imp.calibratedScore,
        }),
        jsonSchema: {
          type: 'object',
          properties: {
            score: { type: 'number' },
            notes: { type: 'string' },
          },
          required: ['score', 'notes'],
        },
        maxOutputTokens: 400,
      });

      if (llm && Number.isFinite(llm.score)) {
        judgeScore = Math.max(0, Math.min(3, Math.round(llm.score)));
        judgeNotes = llm.notes || 'Frontier Judge evaluation';
      }
    }

    if (!judgeNotes) {
      if (dealbreakers.length > 0) {
        judgeScore = 0;
        judgeNotes = `Deterministic audit flagged dealbreaker: ${dealbreakers[0]}`;
      } else if (rawFeatures.valueTierDelta >= 3) {
        judgeScore = 1;
        judgeNotes = `Unfair value tier gap (${supplyItem.estimatedValueTier} vs ${demandItem.estimatedValueTier})`;
      } else if ((detScored?.signals.calibrated_score ?? 0) >= 0.72) {
        judgeScore = 3;
        judgeNotes = 'Strong functional, spec, and parity alignment';
      } else if ((detScored?.signals.calibrated_score ?? 0) >= 0.45) {
        judgeScore = 2;
        judgeNotes = 'Plausible barter candidate';
      } else {
        judgeScore = 1;
        judgeNotes = 'Weak functional fit';
      }
    }

    const rewardWeight = Number(((judgeScore - 1.5) / 1.5).toFixed(3));
    const [inserted] = await db
      .insert(matchOutcomes)
      .values({
        impressionId: imp.id,
        actorUserId: null,
        eventType: 'frontier_judge',
        reasonCode: judgeScore === 0 ? 'judge_dealbreaker' : null,
        rewardWeight,
        judgeScore,
        judgeNotes,
        promotedToGolden: false,
      })
      .returning({ id: matchOutcomes.id });

    const disagreement = imp.calibratedScore >= 0.8 && judgeScore === 0;
    if (disagreement) {
      disagreementsFlagged++;
    }

    results.push({
      impressionId: imp.id,
      outcomeId: inserted.id,
      judgeScore,
      strategyScore: imp.calibratedScore,
      disagreement,
      notes: judgeNotes,
    });
  }

  return {
    judgedCount: results.length,
    disagreementsFlagged,
    results,
  };
}

export async function promoteDisagreementToGolden(
  db: DrizzleDb,
  outcomeId: string
): Promise<{ ok: boolean; fixtureId?: string; error?: string }> {
  const [outcome] = await db
    .select()
    .from(matchOutcomes)
    .where(eq(matchOutcomes.id, outcomeId))
    .limit(1);

  if (!outcome) {
    return { ok: false, error: 'Match outcome not found' };
  }

  const [imp] = await db
    .select()
    .from(matchImpressions)
    .where(eq(matchImpressions.id, outcome.impressionId))
    .limit(1);

  if (!imp || !imp.candidateItemId) {
    return { ok: false, error: 'Associated impression or candidate item not found' };
  }

  const [queryRow] = await db
    .select()
    .from(items)
    .where(eq(items.id, imp.queryItemId))
    .limit(1);
  const [candRow] = await db
    .select()
    .from(items)
    .where(eq(items.id, imp.candidateItemId))
    .limit(1);

  if (!queryRow || !candRow) {
    return { ok: false, error: 'Query or candidate item no longer exists' };
  }

  const toSpec = (row: typeof items.$inferSelect): GoldenFixtureItemSpec => ({
    id: row.id,
    ownerId: row.ownerId,
    intent: row.intent,
    itemKind: row.itemKind,
    flexibility: row.flexibility,
    condition: row.condition,
    category: row.category,
    name: row.name,
    description: row.description,
    specifications: row.specifications ?? {},
    estimatedValueTier: row.estimatedValueTier,
    lat: row.lat,
    lng: row.lng,
    deliveryMethods: row.deliveryMethods ?? ['public_meetup'],
    availableFrom: row.availableFrom ? row.availableFrom.toISOString() : null,
    availableUntil: row.availableUntil ? row.availableUntil.toISOString() : null,
    fixedDate: row.fixedDate ? row.fixedDate.toISOString() : null,
    desiredSummary: row.desiredSummary ?? undefined,
    desiredCategories: row.desiredCategories ?? [],
  });

  const notesLower = (outcome.judgeNotes ?? '').toLowerCase();
  const category: GoldenFixture['category'] =
    notesLower.includes('spec') || notesLower.includes('mount')
      ? 'spec_mismatch'
      : notesLower.includes('value') || notesLower.includes('tier')
      ? 'value_parity'
      : 'negation_trap';

  const fixtureId = `gf_promoted_${outcome.id.slice(0, 8)}`;
  const fixture: GoldenFixture = {
    id: fixtureId,
    name: `Judge Disagreement: ${queryRow.name} vs ${candRow.name}`.slice(0, 120),
    category,
    queryItem: toSpec(queryRow),
    candidates: [toSpec(candRow)],
    expectedMaxScoreForId: { [candRow.id]: 0.45 },
  };

  await db
    .insert(goldenFixtures)
    .values({
      id: fixtureId,
      name: fixture.name,
      category: fixture.category,
      fixtureJson: fixture,
      source: 'promoted_judge',
    })
    .onConflictDoUpdate({
      target: goldenFixtures.id,
      set: {
        name: fixture.name,
        category: fixture.category,
        fixtureJson: fixture,
      },
    });

  await db
    .update(matchOutcomes)
    .set({ promotedToGolden: true })
    .where(eq(matchOutcomes.id, outcomeId));

  return { ok: true, fixtureId };
}
