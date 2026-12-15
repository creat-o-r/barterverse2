import { eq, sql } from 'drizzle-orm';
import { matcherStrategies } from '../../db/schema';
import type { DrizzleDb } from '../ports';

export function teamDraftInterleave<T extends { candidateItem: { id: string } }>(
  listA: T[],
  listB: T[],
  strategyA: string,
  strategyB: string,
  seed?: number
): Array<T & { teamOwner: string }> {
  const result: Array<T & { teamOwner: string }> = [];
  const draftedIds = new Set<string>();
  let idxA = 0;
  let idxB = 0;

  let rngState = (seed ?? Date.now()) >>> 0;
  const nextBit = (): number => {
    rngState = (Math.imul(1664525, rngState) + 1013904223) >>> 0;
    return (rngState >>> 31) & 1;
  };

  while (idxA < listA.length || idxB < listB.length) {
    const pickAFirst = nextBit() === 0;
    const order: Array<'A' | 'B'> = pickAFirst ? ['A', 'B'] : ['B', 'A'];

    for (const team of order) {
      if (team === 'A') {
        while (idxA < listA.length && draftedIds.has(listA[idxA].candidateItem.id)) {
          idxA++;
        }
        if (idxA < listA.length) {
          const card = listA[idxA++];
          draftedIds.add(card.candidateItem.id);
          result.push({ ...card, teamOwner: strategyA });
        }
      } else {
        while (idxB < listB.length && draftedIds.has(listB[idxB].candidateItem.id)) {
          idxB++;
        }
        if (idxB < listB.length) {
          const card = listB[idxB++];
          draftedIds.add(card.candidateItem.id);
          result.push({ ...card, teamOwner: strategyB });
        }
      }
    }
  }

  return result;
}

function sampleStandardNormal(): number {
  const u1 = Math.max(1e-12, Math.random());
  const u2 = Math.random();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Marsaglia and Tsang's method for Gamma(alpha, 1) sampling, used for Beta(alpha, beta).
 */
function sampleGamma(alpha: number): number {
  if (alpha < 1) {
    const u = Math.max(1e-12, Math.random());
    return sampleGamma(alpha + 1) * Math.pow(u, 1 / alpha);
  }
  const d = alpha - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let iter = 0; iter < 100; iter++) {
    let x: number;
    let v: number;
    do {
      x = sampleStandardNormal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return alpha;
}

function sampleBeta(alpha: number, beta: number): number {
  const a = Math.max(0.05, alpha);
  const b = Math.max(0.05, beta);
  const x = sampleGamma(a);
  const y = sampleGamma(b);
  if (x + y <= 1e-12) return a / (a + b);
  return x / (x + y);
}

export function selectBanditStrategy(
  strategies: Array<{
    id: string;
    alphaSuccess: number;
    betaFailure: number;
    status: string;
  }>,
  explorationRate = 0.12
): string {
  const eligible = strategies.filter(
    (s) => s.status === 'active' || s.status === 'candidate'
  );
  if (eligible.length === 0) {
    return 'det_hybrid_rrf@v1';
  }
  if (eligible.length === 1) {
    return eligible[0].id;
  }

  // ~12% epsilon exploration across eligible strategies
  if (Math.random() < explorationRate) {
    const idx = Math.floor(Math.random() * eligible.length);
    return eligible[idx].id;
  }

  let bestId = eligible[0].id;
  let bestSample = -1;
  for (const s of eligible) {
    const sample = sampleBeta(s.alphaSuccess, s.betaFailure);
    if (sample > bestSample) {
      bestSample = sample;
      bestId = s.id;
    }
  }
  return bestId;
}

export async function updateBanditPosterior(
  db: DrizzleDb,
  strategyId: string,
  rewardWeight: number
): Promise<void> {
  if (rewardWeight === 0) return;
  if (rewardWeight > 0) {
    const delta = Math.min(1.2, Math.max(0.05, rewardWeight));
    await db
      .update(matcherStrategies)
      .set({
        alphaSuccess: sql`${matcherStrategies.alphaSuccess} + ${delta}`,
        updatedAt: new Date(),
      })
      .where(eq(matcherStrategies.id, strategyId));
  } else {
    const delta = Math.min(1.0, Math.max(0.05, Math.abs(rewardWeight)));
    await db
      .update(matcherStrategies)
      .set({
        betaFailure: sql`${matcherStrategies.betaFailure} + ${delta}`,
        updatedAt: new Date(),
      })
      .where(eq(matcherStrategies.id, strategyId));
  }
}
