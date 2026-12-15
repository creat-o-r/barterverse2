import type { EdgeSignals, MatchItemSummary, MatchResultCard } from '../../../core/domain/types';
import { api, type ItemDTO } from '../api';
import { completeByoJson } from './runtime';
import type { ByoAiConnection, ByoRerankCandidateDecision } from './types';

const RERANK_JSON_SCHEMA = {
  type: 'object',
  properties: {
    decisions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          candidateItemId: { type: 'string' },
          p_fulfill: { type: 'number', minimum: 0, maximum: 1 },
          p_logistics: { type: 'number', minimum: 0, maximum: 1 },
          p_fairness: { type: 'number', minimum: 0, maximum: 1 },
          p_synergy: { type: 'number', minimum: 0, maximum: 1 },
          dealbreakers: { type: 'array', items: { type: 'string' } },
          rationale: { type: 'string' },
          suggestedBundleAddItemId: { type: ['string', 'null'] },
          bundleNote: { type: ['string', 'null'] },
        },
        required: [
          'candidateItemId',
          'p_fulfill',
          'p_logistics',
          'p_fairness',
          'p_synergy',
          'dealbreakers',
          'rationale',
        ],
      },
    },
  },
  required: ['decisions'],
} as const;

function clamp01(n: number, fallback = 0.5): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

export async function runClientDeepRerank(
  queryItem: ItemDTO | MatchItemSummary,
  candidates: MatchResultCard[],
  connection: ByoAiConnection
): Promise<MatchResultCard[]> {
  if (candidates.length === 0) return candidates;

  const topBatch = candidates.slice(0, 12);
  const candidateIds = new Set(topBatch.map((c) => c.candidateItem.id));

  const system = [
    'You are BarterVerse v2 Deep Match Auditor.',
    'Evaluate how well each candidate item matches the query item in a non-monetary barter.',
    'Check negations ("no cracked screen", etc.), mount/model compatibility, value parity (p_fairness), logistics, and cross-category synergy.',
    'Return ONLY JSON matching the requested schema. Never invent candidateItemId values.',
  ].join(' ');

  const promptPayload = {
    queryItem: {
      id: queryItem.id,
      intent: queryItem.intent,
      itemKind: queryItem.itemKind,
      flexibility: queryItem.flexibility,
      condition: queryItem.condition,
      category: queryItem.category,
      name: queryItem.name,
      description: queryItem.description,
      specifications: queryItem.specifications,
      estimatedValueTier: queryItem.estimatedValueTier,
      deliveryMethods: queryItem.deliveryMethods,
      desiredSummary: 'desiredSummary' in queryItem ? queryItem.desiredSummary : undefined,
      desiredCategories: 'desiredCategories' in queryItem ? queryItem.desiredCategories : undefined,
    },
    candidates: topBatch.map((c) => ({
      candidateItemId: c.candidateItem.id,
      name: c.candidateItem.name,
      intent: c.candidateItem.intent,
      itemKind: c.candidateItem.itemKind,
      condition: c.candidateItem.condition,
      category: c.candidateItem.category,
      description: c.candidateItem.description,
      specifications: c.candidateItem.specifications,
      estimatedValueTier: c.candidateItem.estimatedValueTier,
      deliveryMethods: c.candidateItem.deliveryMethods,
      distanceKm: c.candidateItem.distanceKm,
      baselineScore: c.finalScore,
    })),
  };

  const response = await completeByoJson<{ decisions: ByoRerankCandidateDecision[] }>(connection, {
    system,
    prompt: `Audit these ${topBatch.length} match candidates:\n${JSON.stringify(promptPayload)}`,
    jsonSchema: RERANK_JSON_SCHEMA as unknown as Record<string, unknown>,
    temperature: 0.15,
    maxTokens: 2000,
    activity: {
      kind: 'deep_rerank',
      label: 'Deep Match Audit',
      detail: queryItem.name,
    },
  });

  const decisionMap = new Map<string, ByoRerankCandidateDecision>();
  for (const d of response.decisions ?? []) {
    if (d && typeof d.candidateItemId === 'string' && candidateIds.has(d.candidateItemId)) {
      decisionMap.set(d.candidateItemId, d);
    }
  }

  const strategyId =
    connection.provider === 'chrome_nano' || connection.provider === 'ollama_local'
      ? 'client_local_nano@v1'
      : 'user_byo_oauth@v1';

  const updatedCards: MatchResultCard[] = await Promise.all(
    candidates.map(async (card) => {
      const d = decisionMap.get(card.candidateItem.id);
      if (!d) return card;

      const pFulfill = clamp01(d.p_fulfill, card.signals.p_fulfill);
      const pLogistics = clamp01(d.p_logistics, card.signals.p_logistics);
      const pFairness = clamp01(d.p_fairness, card.signals.p_fairness);
      const pSynergy = clamp01(d.p_synergy, card.signals.p_synergy);
      const dealbreakers = Array.isArray(d.dealbreakers)
        ? d.dealbreakers.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];

      const penalty = dealbreakers.length > 0 ? 0.35 : 1;
      const calibrated = clamp01(
        (0.42 * pFulfill + 0.25 * pFairness + 0.2 * pLogistics + 0.13 * pSynergy) * penalty
      );

      const bundleAdjustment =
        d.suggestedBundleAddItemId && candidateIds.has(d.suggestedBundleAddItemId)
          ? {
              addItemIds: [d.suggestedBundleAddItemId],
              note: d.bundleNote || 'Suggested bundle item for fairer value parity.',
            }
          : card.signals.bundleAdjustment ?? null;

      const signals: EdgeSignals = {
        ...card.signals,
        p_fulfill: pFulfill,
        p_logistics: pLogistics,
        p_fairness: pFairness,
        p_synergy: pSynergy,
        calibrated_score: calibrated,
        dealbreakers,
        rationale: d.rationale || card.signals.rationale,
        bundleAdjustment,
      };

      const finalScore = card.isGiftOverride ? Math.max(0.9, calibrated) : calibrated;

      // Persist user-scoped override (never writes shared global match_edges)
      try {
        await api.saveUserMatchOverride({
          fromItemId: queryItem.id,
          toItemId: card.candidateItem.id,
          strategyId,
          signals,
        });
      } catch {
        // Non-fatal if offline or unauthenticated
      }

      return {
        ...card,
        strategyId,
        strategyVersion: connection.model,
        source: 'user_override' as const,
        badge: 'byo_ai' as const,
        signals,
        finalScore,
      };
    })
  );

  return updatedCards.sort((a, b) => b.finalScore - a.finalScore);
}
