import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import type { PlatformAIPort } from '../src/core/ports';
import {
  parseOrRefineQuickListHeuristic,
  reconcileQuickListResult,
  type QuickListDraft,
} from '../src/core/quick-list';
import { items, projectItems } from '../src/db/schema';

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

describe('Conversational Quick-List Refinement (Core + API)', () => {
  describe('Heuristic multi-turn refiner', () => {
    it('refines condition, delivery methods, rename, standalone wants, gift invariant, removals, additive items, and project settings', () => {
      const initial = parseOrRefineQuickListHeuristic(
        'Offering a Keychron Q1 mechanical keyboard (like new) and looking for an ergonomic mouse. Also gifting an old desk lamp.'
      );
      expect(initial.extractedItems).toHaveLength(3);
      expect(initial.extractedItems.map((i) => i.intent)).toEqual([
        'offer_trade',
        'want',
        'offer_gift',
      ]);
      expect(initial.extractedItems[0].returnWants).toEqual([]);
      expect(initial.changes).toHaveLength(3);

      // Compound refinement on card #1 + remove card #3 (the gift)
      const turn2 = parseOrRefineQuickListHeuristic(
        'Set condition to brand new, add shipping, and remove card #3',
        initial.extractedItems
      );
      expect(turn2.extractedItems).toHaveLength(2);
      expect(turn2.extractedItems[0].clientId).toBe(initial.extractedItems[0].clientId);
      expect(turn2.extractedItems[0].condition).toBe('new');
      expect(turn2.extractedItems[0].deliveryMethods).toContain('ship');
      expect(turn2.changes?.some((c) => c.kind === 'updated')).toBe(true);
      expect(turn2.changes?.some((c) => c.kind === 'removed')).toBe(true);
      expect(turn2.assistantReply).not.toMatch(/\$|\btier\s*[1-5]\b/i);

      // Rename + add standalone want card + project settings
      const turn3 = parseOrRefineQuickListHeuristic(
        'Rename card #1 to Keychron Q1 Pro; add return want Studio headphones; rename project to Desk Gear Swap; make project shared',
        turn2.extractedItems
      );
      expect(turn3.extractedItems[0].name).toBe('Keychron Q1 Pro');
      expect(turn3.extractedItems[0].returnWants).toEqual([]);
      expect(
        turn3.extractedItems.some(
          (w) => w.intent === 'want' && w.name.toLowerCase() === 'studio headphones'
        )
      ).toBe(true);
      expect(turn3.suggestedProjectName).toBe('Desk Gear Swap');
      expect(turn3.suggestedProjectVisibility).toBe('shared');

      // Additive item preserves existing cards
      const turn4 = parseOrRefineQuickListHeuristic(
        'Also add a spare USB-C hub in brand new condition',
        turn3.extractedItems
      );
      expect(turn4.extractedItems).toHaveLength(4);
      expect(turn4.extractedItems[0].name).toBe('Keychron Q1 Pro');
      expect(turn4.extractedItems[3].condition).toBe('new');

      // Switching card #1 to gift clears return-wants & desiredSummary
      const turn5 = parseOrRefineQuickListHeuristic(
        'Make card #1 a gift',
        turn4.extractedItems
      );
      expect(turn5.extractedItems[0].intent).toBe('offer_gift');
      expect(turn5.extractedItems[0].returnWants).toEqual([]);
      expect(turn5.extractedItems[0].desiredCategories).toEqual([]);
      expect(turn5.extractedItems[0].desiredSummary).toBeUndefined();
      expect(turn5.extractedItems[0].estimatedValueTier).toBe(1);
      expect(turn5.assistantReply).not.toMatch(/\$|\btier\s*[1-5]\b/i);
      for (const ch of turn5.changes ?? []) {
        expect(ch.detail ?? '').not.toMatch(/\$|\btier\s*[1-5]\b/i);
      }
    });
  });

  describe('reconcileQuickListResult', () => {
    const baseDraft: QuickListDraft = {
      clientId: 'cid-1',
      existingItemId: 'item_existing_1',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Photography',
      name: 'Sony 35mm Lens',
      description: 'Sharp prime lens',
      estimatedValueTier: 3,
      deliveryMethods: ['public_meetup'],
      specifications: { mount: 'Sony E' },
      desiredCategories: [],
      returnWants: [],
    };

    it('preserves existingItemId and clientId, enforces offer_gift invariant, and strips forbidden copy', () => {
      const reconciled = reconcileQuickListResult(
        [baseDraft],
        {
          assistantReply: 'Converted to a gift (estimated tier 4, around $200).',
          action: 'replace_all',
          extractedItems: [
            {
              clientId: 'cid-1',
              intent: 'offer_gift',
              category: 'Photography',
              name: 'Sony 35mm Lens',
              description: 'Gifting my sharp prime lens',
              returnWants: [{ name: 'Should be stripped', category: 'General' }],
            },
          ],
        },
        'Turn it into a gift'
      );

      expect(reconciled).not.toBeNull();
      expect(reconciled!.extractedItems).toHaveLength(1);
      expect(reconciled!.extractedItems[0].existingItemId).toBe('item_existing_1');
      expect(reconciled!.extractedItems[0].intent).toBe('offer_gift');
      expect(reconciled!.extractedItems[0].returnWants).toEqual([]);
      expect(reconciled!.extractedItems[0].desiredCategories).toEqual([]);
      expect(reconciled!.changes?.[0].kind).toBe('updated');
      expect(reconciled!.assistantReply).not.toMatch(/\$|\btier\s*[1-5]\b/i);
    });

    it('protects currentDrafts when small model returns empty array without removal intent', () => {
      const reconciled = reconcileQuickListResult(
        [baseDraft],
        {
          assistantReply: 'What condition is it in?',
          extractedItems: [],
        },
        'Can you check the lens details?'
      );
      expect(reconciled).not.toBeNull();
      expect(reconciled!.extractedItems).toHaveLength(1);
      expect(reconciled!.extractedItems[0].clientId).toBe('cid-1');
    });

    it('appends new items on purely additive prompt if model omitted existing cards', () => {
      const reconciled = reconcileQuickListResult(
        [baseDraft],
        {
          assistantReply: 'Added tripod.',
          extractedItems: [
            {
              intent: 'offer_gift',
              category: 'Photography',
              name: 'Carbon Tripod',
              description: 'Lightweight travel tripod',
            },
          ],
        },
        'Also add a carbon tripod gift'
      );
      expect(reconciled).not.toBeNull();
      expect(reconciled!.extractedItems).toHaveLength(2);
      expect(reconciled!.extractedItems[0].existingItemId).toBe('item_existing_1');
      expect(reconciled!.extractedItems[1].name).toBe('Carbon Tripod');
    });
  });

  describe('API integration (/api/quick-list/parse & /api/quick-list/commit)', () => {
    let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

    beforeAll(async () => {
      const offlineAi: PlatformAIPort = {
        providerName: 'deterministic_offline',
        isAvailable: () => false,
        embed: async () => [],
        completeJSON: async () => null,
        completeText: async () => null,
      };
      env = await createLocalTestEnvironment({
        dataDir: ':memory:',
        autoSeed: true,
        ai: offlineAi,
      });
    });

    afterAll(async () => {
      await env.close();
    });

    it('supports multi-turn refinement on /api/quick-list/parse and updates existing listings on /api/quick-list/commit', async () => {
      const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
      const bobCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');

      // Turn 1: initial extraction
      const parse1 = await env.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({
            text: 'Offering a studio condenser mic (good condition) looking for a desk arm.',
          }),
        })
      );
      expect(parse1.status).toBe(200);
      const body1 = (await parse1.json()) as {
        extractedItems: QuickListDraft[];
        changes: Array<{ kind: string }>;
      };
      expect(body1.extractedItems).toHaveLength(2);
      expect(body1.extractedItems[0].intent).toBe('offer_trade');
      expect(body1.extractedItems[1].intent).toBe('want');
      expect(body1.extractedItems[1].name.toLowerCase()).toContain('desk arm');
      expect(body1.changes).toHaveLength(2);

      // Turn 2: conversational refinement with currentDrafts
      const parse2 = await env.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({
            text: 'Make it like new and add shipping',
            currentDrafts: body1.extractedItems,
          }),
        })
      );
      expect(parse2.status).toBe(200);
      const body2 = (await parse2.json()) as {
        extractedItems: QuickListDraft[];
        changes: Array<{ kind: string; detail?: string }>;
      };
      expect(body2.extractedItems[0].condition).toBe('like_new');
      expect(body2.extractedItems[0].deliveryMethods).toContain('ship');
      expect(body2.changes.some((c) => c.kind === 'updated')).toBe(true);

      // Commit the new listings (offer + standalone want)
      const commitNew = await env.app.fetch(
        new Request('http://localhost/api/quick-list/commit', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({
            items: body2.extractedItems,
            saveAsProject: false,
          }),
        })
      );
      expect(commitNew.status).toBe(201);
      const committedNew = (await commitNew.json()) as {
        createdItems: Array<{ id: string; name: string }>;
        updatedItems: Array<{ id: string }>;
      };
      expect(committedNew.createdItems).toHaveLength(2);
      expect(committedNew.updatedItems).toEqual([]);
      const liveItemId = committedNew.createdItems[0].id;

      // Cross-user guard: Ben cannot update Alice's listing via quick-list/commit
      const bobAttempt = await env.app.fetch(
        new Request('http://localhost/api/quick-list/commit', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: bobCookie },
          body: JSON.stringify({
            items: [
              {
                ...body2.extractedItems[0],
                existingItemId: liveItemId,
                name: 'Hijacked Item',
              },
            ],
          }),
        })
      );
      expect(bobAttempt.status).toBe(403);

      // Alice loads her live listing into Quick-List, refines via chat, and commits update + project
      const liveDraft: QuickListDraft = {
        ...body2.extractedItems[0],
        existingItemId: liveItemId,
      };
      const parseLive = await env.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({
            text: 'Rename card #1 to Rode NT1 Condenser Mic and add return want Pop filter',
            currentDrafts: [liveDraft],
          }),
        })
      );
      expect(parseLive.status).toBe(200);
      const refinedLive = (await parseLive.json()) as {
        extractedItems: QuickListDraft[];
      };
      expect(refinedLive.extractedItems).toHaveLength(2);
      expect(refinedLive.extractedItems[0].existingItemId).toBe(liveItemId);
      expect(refinedLive.extractedItems[0].name).toBe('Rode NT1 Condenser Mic');
      expect(refinedLive.extractedItems[1].intent).toBe('want');
      expect(refinedLive.extractedItems[1].name.toLowerCase()).toBe('pop filter');

      const commitUpdate = await env.app.fetch(
        new Request('http://localhost/api/quick-list/commit', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: aliceCookie },
          body: JSON.stringify({
            items: refinedLive.extractedItems,
            saveAsProject: true,
            projectName: 'Studio Mic Update',
            projectVisibility: 'shared',
          }),
        })
      );
      expect(commitUpdate.status).toBe(201);
      const updatedBody = (await commitUpdate.json()) as {
        createdItems: Array<{ id: string }>;
        updatedItems: Array<{ id: string; name: string }>;
        project: { id: string; name: string; itemCount: number } | null;
      };
      expect(updatedBody.createdItems).toHaveLength(1);
      expect(updatedBody.updatedItems).toHaveLength(1);
      expect(updatedBody.updatedItems[0].id).toBe(liveItemId);
      expect(updatedBody.updatedItems[0].name).toBe('Rode NT1 Condenser Mic');
      expect(updatedBody.project?.itemCount).toBe(2);

      const [wantRow] = await env.ports.db.drizzle
        .select()
        .from(items)
        .where(eq(items.id, updatedBody.createdItems[0].id));
      expect(wantRow).toBeDefined();
      expect(wantRow.intent).toBe('want');
      expect(wantRow.linkedOfferId).toBeNull();
      expect(wantRow.name.toLowerCase()).toBe('pop filter');

      const projLinks = await env.ports.db.drizzle
        .select()
        .from(projectItems)
        .where(eq(projectItems.projectId, updatedBody.project!.id));
      expect(projLinks.some((l) => l.itemId === liveItemId)).toBe(true);
    });

    it('passes currentDrafts to Platform AI and reconciles AI response when AI is available', async () => {
      let capturedPrompt = '';
      const mockAi: PlatformAIPort = {
        providerName: 'mock_ai',
        isAvailable: () => true,
        embed: async () => [],
        completeText: async () => null,
        completeJSON: async <T>(opts: { prompt: string }) => {
          capturedPrompt = opts.prompt;
          return {
            assistantReply: 'Updated condition and added shipping.',
            action: 'replace_all',
            extractedItems: [
              {
                clientId: 'mock-cid-1',
                intent: 'offer_trade',
                itemKind: 'physical',
                flexibility: 'category',
                condition: 'like_new',
                category: 'Photography',
                name: 'Fujifilm X-T4 Camera',
                description: 'Mirrorless body with 2 batteries',
                deliveryMethods: ['public_meetup', 'ship'],
                returnWants: [],
              },
            ],
          } as unknown as T;
        },
      };

      const aiEnv = await createLocalTestEnvironment({
        dataDir: ':memory:',
        autoSeed: true,
        ai: mockAi,
      });

      try {
        const aliceCookie = await signInAndGetCookie(aiEnv.app, 'alice@barter.local', 'barter1234');
        const res = await aiEnv.app.fetch(
          new Request('http://localhost/api/quick-list/parse', {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: aliceCookie },
            body: JSON.stringify({
              text: 'Set condition to like new and allow shipping',
              currentDrafts: [
                {
                  clientId: 'mock-cid-1',
                  existingItemId: 'item_live_99',
                  intent: 'offer_trade',
                  itemKind: 'physical',
                  flexibility: 'category',
                  condition: 'good',
                  category: 'Photography',
                  name: 'Fujifilm X-T4 Camera',
                  description: 'Mirrorless body',
                  estimatedValueTier: 4,
                  deliveryMethods: ['public_meetup'],
                  specifications: {},
                  desiredCategories: [],
                  returnWants: [],
                },
              ],
            }),
          })
        );
        expect(res.status).toBe(200);
        expect(capturedPrompt).toContain('item_live_99');
        const json = (await res.json()) as {
          extractedItems: QuickListDraft[];
          changes: Array<{ kind: string }>;
        };
        expect(json.extractedItems[0].existingItemId).toBe('item_live_99');
        expect(json.extractedItems[0].condition).toBe('like_new');
        expect(json.extractedItems[0].deliveryMethods).toContain('ship');
        expect(json.changes[0].kind).toBe('updated');
      } finally {
        await aiEnv.close();
      }
    });
  });
});
