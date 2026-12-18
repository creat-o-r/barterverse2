import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { embedTextDeterministic } from '../src/core/ai/embeddings';
import type { PlatformAIPort, StructuredLLMRequest } from '../src/core/ports';
import {
  buildQuickListUserPrompt,
  normalizeQuickListResponse,
  parseQuickListHeuristic,
} from '../src/core/quick-list';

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

describe('Quick-List parsing, normalization, and API round-trip', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('extracts a clean, schema-valid listing from messy shorthand "trek bike xtra large brokenm"', () => {
    const res = parseQuickListHeuristic('trek bike xtra large brokenm');
    expect(res.extractedItems).toHaveLength(1);

    const item = res.extractedItems[0];
    expect(item.intent).toBe('offer_trade');
    expect(item.itemKind).toBe('physical');
    expect(item.category).toBe('Sports & Outdoors');
    expect(item.condition).toBe('for_parts');
    expect(item.specifications).toEqual({
      brand: 'Trek',
      size: 'XL',
    });
    expect(item.name).toContain('Trek');
    expect(item.name).toContain('XL');
    expect(item.name.toLowerCase()).not.toContain('brokenm');
    expect(item.name.toLowerCase()).not.toContain('xtra');
    expect(item.description.toLowerCase()).not.toContain('brokenm');
    expect(item.description.toLowerCase()).not.toContain('xtra');
    expect(item.estimatedValueTier).toBeLessThanOrEqual(2);

    expect(res.assistantReply).toContain('?');
    expect(res.assistantReply).not.toMatch(/\$|\btier\s*[1-5]\b/i);
  });

  it('does not misclassify "unbroken glass table" as for_parts', () => {
    const res = parseQuickListHeuristic('unbroken glass table');
    expect(res.extractedItems).toHaveLength(1);
    expect(res.extractedItems[0].condition).toBe('good');
  });

  it('splits multi-item conversational prompts into structured offers, return-wants, and gifts', () => {
    const res = parseQuickListHeuristic(
      'Offering a Keychron Q1 mechanical keyboard (like new) and looking for an ergonomic mouse or USB-C audio interface. Also gifting an old desk lamp.'
    );
    expect(res.extractedItems).toHaveLength(2);

    const offer = res.extractedItems[0];
    expect(offer.intent).toBe('offer_trade');
    expect(offer.condition).toBe('like_new');
    expect(offer.specifications.brand).toBe('Keychron');
    expect(offer.returnWants).toHaveLength(2);

    const gift = res.extractedItems[1];
    expect(gift.intent).toBe('offer_gift');
    expect(gift.flexibility).toBe('any');
    expect(gift.returnWants).toEqual([]);
    expect(gift.estimatedValueTier).toBe(1);
  });

  it('normalizes messy LLM JSON outputs and enforces gift & non-physical invariants', () => {
    const normalized = normalizeQuickListResponse(
      {
        assistantReply: 'Drafted for you (estimated tier 4, around $200).',
        extractedItems: [
          {
            intent: 'trade',
            itemKind: 'physical',
            condition: 'broken',
            category: 'General',
            name: 'Trek bike XL',
            description: 'brokenm frame needs repair',
            estimatedValueTier: '99',
            deliveryMethods: ['local pickup', 'bogus_method'],
            specifications: {},
          },
          {
            intent: 'offer_gift',
            flexibility: 'strict',
            category: 'Home & Furniture',
            name: 'Free Desk Lamp',
            description: 'Works fine',
            estimatedValueTier: 4,
            desiredCategories: ['Electronics'],
            desiredSummary: 'Should be cleared',
            returnWants: [{ name: 'Should be cleared', category: 'Electronics' }],
          },
          {
            intent: 'offer_trade',
            itemKind: 'digital',
            condition: 'like_new',
            category: 'Digital',
            name: 'Figma UI Kit',
            description: 'Component library',
            deliveryMethods: ['pickup'],
          },
        ],
      },
      'trek bike xtra large brokenm'
    );

    expect(normalized).not.toBeNull();
    expect(normalized!.extractedItems).toHaveLength(3);

    const [bike, gift, digital] = normalized!.extractedItems;
    expect(bike.intent).toBe('offer_trade');
    expect(bike.condition).toBe('for_parts');
    expect(bike.category).toBe('Sports & Outdoors');
    expect(bike.deliveryMethods).toEqual(['pickup']);
    expect(bike.estimatedValueTier).toBe(4); // clamped 99 -> 5, then reduced by 1 for for_parts
    expect(bike.specifications.brand).toBe('Trek');
    expect(bike.specifications.size).toBe('XL');

    expect(gift.intent).toBe('offer_gift');
    expect(gift.flexibility).toBe('any');
    expect(gift.returnWants).toEqual([]);
    expect(gift.desiredCategories).toEqual([]);
    expect(gift.desiredSummary).toBeUndefined();
    expect(gift.estimatedValueTier).toBe(1);

    expect(digital.condition).toBe('not_applicable');
    expect(digital.deliveryMethods).toContain('digital');

    expect(normalized!.assistantReply).toContain('?');
    expect(normalized!.assistantReply).not.toMatch(/\$|\btier\s*[1-5]\b/i);
  });

  it('commits parsed "trek bike xtra large brokenm" draft cleanly through the API', async () => {
    const cookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');

    const parseRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/parse', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ text: 'trek bike xtra large brokenm' }),
      })
    );
    expect(parseRes.status).toBe(200);
    const parsed = (await parseRes.json()) as ReturnType<typeof parseQuickListHeuristic>;
    expect(parsed.extractedItems).toHaveLength(1);
    expect(parsed.extractedItems[0].condition).toBe('for_parts');

    const commitRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          items: parsed.extractedItems,
          saveAsProject: false,
        }),
      })
    );
    expect([200, 201]).toContain(commitRes.status);
    const committed = (await commitRes.json()) as {
      createdItems: Array<{
        condition: string;
        specifications: Record<string, string>;
        category: string;
      }>;
    };
    expect(committed.createdItems).toHaveLength(1);
    expect(committed.createdItems[0].condition).toBe('for_parts');
    expect(committed.createdItems[0].category).toBe('Sports & Outdoors');
    expect(committed.createdItems[0].specifications).toMatchObject({
      brand: 'Trek',
      size: 'XL',
    });
  });

  it('persists Quick-List draft imageUrls through commit and rejects more than 5 images', async () => {
    const cookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );

    const form = new FormData();
    form.append('file', new Blob([tinyPng], { type: 'image/png' }), 'tiny.png');
    const uploadRes = await env.app.fetch(
      new Request('http://localhost/api/uploads', {
        method: 'POST',
        headers: { cookie },
        body: form,
      })
    );
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as { url: string; key: string };
    expect(uploaded.url).toMatch(/^\/api\/uploads\//);

    const parsed = parseQuickListHeuristic('Offering a Canon AE-1 camera in good condition');
    const commitRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          items: [{ ...parsed.extractedItems[0], imageUrls: [uploaded.url] }],
          saveAsProject: false,
        }),
      })
    );
    expect([200, 201]).toContain(commitRes.status);
    const committed = (await commitRes.json()) as {
      createdItems: Array<{ imageUrls: string[] }>;
    };
    expect(committed.createdItems).toHaveLength(1);
    expect(committed.createdItems[0].imageUrls).toEqual([uploaded.url]);

    const tooManyRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          items: [
            {
              ...parsed.extractedItems[0],
              imageUrls: Array.from({ length: 6 }, () => uploaded.url),
            },
          ],
          saveAsProject: false,
        }),
      })
    );
    expect(tooManyRes.status).toBe(400);
  });

  it('orders photographed listings first with photosFirst=true and filters with hasImages=true', async () => {
    const cookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );

    const form = new FormData();
    form.append('file', new Blob([tinyPng], { type: 'image/png' }), 'photo.png');
    const uploadRes = await env.app.fetch(
      new Request('http://localhost/api/uploads', {
        method: 'POST',
        headers: { cookie },
        body: form,
      })
    );
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as { url: string };

    const photoItemRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          itemKind: 'physical',
          category: 'Electronics',
          name: 'Photographed Synth Module',
          description: 'Has crisp photos for testing photosFirst ordering.',
          imageUrls: [uploaded.url],
        }),
      })
    );
    expect(photoItemRes.status).toBe(201);

    // Create a newer text-only item afterwards
    const textItemRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          intent: 'want',
          itemKind: 'physical',
          category: 'Electronics',
          name: 'Newer Text-Only Want',
          description: 'Created after the photo listing with no images.',
          imageUrls: [],
        }),
      })
    );
    expect(textItemRes.status).toBe(201);

    const photosFirstRes = await env.app.fetch(
      new Request('http://localhost/api/items?sort=newest&photosFirst=true&limit=20')
    );
    expect(photosFirstRes.status).toBe(200);
    const pfBody = (await photosFirstRes.json()) as {
      items: Array<{ name: string; imageUrls: string[] }>;
    };
    expect(pfBody.items.length).toBeGreaterThan(1);
    expect(pfBody.items[0].imageUrls.length).toBeGreaterThan(0);

    // All photographed items must precede all text-only items
    const firstTextIdx = pfBody.items.findIndex((i) => i.imageUrls.length === 0);
    expect(firstTextIdx).toBeGreaterThan(0);
    expect(pfBody.items.slice(firstTextIdx).every((i) => i.imageUrls.length === 0)).toBe(true);

    const hasImagesRes = await env.app.fetch(
      new Request('http://localhost/api/items?hasImages=true&limit=20')
    );
    expect(hasImagesRes.status).toBe(200);
    const hiBody = (await hasImagesRes.json()) as {
      items: Array<{ imageUrls: string[] }>;
    };
    expect(hiBody.items.length).toBeGreaterThan(0);
    expect(hiBody.items.every((i) => i.imageUrls.length > 0)).toBe(true);
  });

  it('auto-lists from uploaded images with empty text (offline fallback) and with vision Platform AI', async () => {
    const cookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );

    const form = new FormData();
    form.append('file', new Blob([tinyPng], { type: 'image/png' }), 'sony-a7-camera.png');
    const uploadRes = await env.app.fetch(
      new Request('http://localhost/api/uploads', {
        method: 'POST',
        headers: { cookie },
        body: form,
      })
    );
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as { url: string; key: string };

    // 1. Offline heuristic auto-list with empty text + image filename hint
    const offlineParseRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/parse', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          text: '',
          images: [{ url: uploaded.url, key: uploaded.key, name: 'sony-a7-camera.png', mimeType: 'image/png' }],
        }),
      })
    );
    expect(offlineParseRes.status).toBe(200);
    const offlineParsed = (await offlineParseRes.json()) as {
      extractedItems: Array<{
        name: string;
        category: string;
        imageUrls?: string[];
        specifications: Record<string, string>;
      }>;
    };
    expect(offlineParsed.extractedItems).toHaveLength(1);
    expect(offlineParsed.extractedItems[0].category).toBe('Photography');
    expect(offlineParsed.extractedItems[0].specifications.brand).toBe('Sony');
    expect(offlineParsed.extractedItems[0].imageUrls).toEqual([uploaded.url]);

    // 2. Vision Platform AI receives decoded base64 image bytes and maps imageIndices -> uploaded URL
    const capturedRequests: StructuredLLMRequest[] = [];
    const visionAi: PlatformAIPort = {
      providerName: 'mock-vision',
      isAvailable: () => true,
      async embed(texts) {
        return texts.map(embedTextDeterministic);
      },
      async completeJSON<T>(opts: StructuredLLMRequest) {
        capturedRequests.push(opts);
        return {
          assistantReply: 'Identified a Fuji X-T5 body from your photo.',
          extractedItems: [
            {
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'like_new',
              category: 'Photography',
              name: 'Fujifilm X-T5 Mirrorless Body',
              description: 'Silver body seen in photo with clean dials and sensor cap.',
              specifications: { brand: 'Fujifilm', model: 'X-T5' },
              deliveryMethods: ['public_meetup', 'ship'],
              imageIndices: [0],
            },
          ],
        } as unknown as T;
      },
    };

    const visionEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      ai: visionAi,
    });

    try {
      const vCookie = await signInAndGetCookie(visionEnv.app, 'alice@barter.local', 'barter1234');
      const vForm = new FormData();
      vForm.append('file', new Blob([tinyPng], { type: 'image/png' }), 'IMG_1024.png');
      const vUploadRes = await visionEnv.app.fetch(
        new Request('http://localhost/api/uploads', {
          method: 'POST',
          headers: { cookie: vCookie },
          body: vForm,
        })
      );
      expect(vUploadRes.status).toBe(201);
      const vUploaded = (await vUploadRes.json()) as { url: string; key: string };

      const vParseRes = await visionEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: vCookie },
          body: JSON.stringify({
            text: '',
            images: [{ url: vUploaded.url, key: vUploaded.key, name: 'IMG_1024.png', mimeType: 'image/png' }],
          }),
        })
      );
      expect(vParseRes.status).toBe(200);
      const capturedRequest = capturedRequests[0];
      expect(capturedRequest?.images).toHaveLength(1);
      expect(capturedRequest?.images?.[0]?.mimeType).toBe('image/png');
      expect(capturedRequest?.images?.[0]?.base64.length).toBeGreaterThan(10);

      const vParsed = (await vParseRes.json()) as {
        extractedItems: Array<{ name: string; imageUrls?: string[]; condition: string }>;
      };
      expect(vParsed.extractedItems).toHaveLength(1);
      expect(vParsed.extractedItems[0].name).toBe('Fujifilm X-T5 Mirrorless Body');
      expect(vParsed.extractedItems[0].condition).toBe('like_new');
      expect(vParsed.extractedItems[0].imageUrls).toEqual([vUploaded.url]);

      // Reject empty text with no images
      const emptyRes = await visionEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: vCookie },
          body: JSON.stringify({ text: '   ' }),
        })
      );
      expect(emptyRes.status).toBe(400);
    } finally {
      await visionEnv.close();
    }
  });

  it('builds non-empty vision prompt for blank text, retries on frontier when fast returns empty, and loads draft imageUrls on refinement', async () => {
    const promptJson = buildQuickListUserPrompt({
      text: '',
      images: [{ url: '/api/uploads/a.jpg', name: '1000037860.jpg' }],
    });
    const parsedPrompt = JSON.parse(promptJson) as {
      userMessage: string;
      attachedImages?: Array<{ index: number; name: string }>;
    };
    expect(parsedPrompt.userMessage.trim().length).toBeGreaterThan(10);
    expect(parsedPrompt.attachedImages).toEqual([{ index: 0, name: '1000037860.jpg' }]);

    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64'
    );

    const calls: StructuredLLMRequest[] = [];
    const retryVisionAi: PlatformAIPort = {
      providerName: 'mock-vision-retry',
      isAvailable: () => true,
      async embed(texts) {
        return texts.map(embedTextDeterministic);
      },
      async completeJSON<T>(opts: StructuredLLMRequest) {
        calls.push(opts);
        // Simulate fast tier returning empty extractedItems (like Llama-4-Scout did on blank userMessage)
        if (opts.tier === 'fast' && calls.length === 1) {
          return {
            assistantReply: 'What is this load of wood for?',
            action: 'no_change',
            extractedItems: [],
          } as unknown as T;
        }
        // Frontier retry succeeds with concrete listing
        if (opts.tier === 'frontier') {
          return {
            assistantReply: 'Drafted a listing for your trailer load of firewood.',
            action: 'replace_all',
            extractedItems: [
              {
                intent: 'offer_trade',
                itemKind: 'physical',
                flexibility: 'category',
                condition: 'good',
                category: 'Home & Furniture',
                name: 'Trailer Load of Split Firewood Bags',
                description: 'Bulk white sacks of seasoned firewood loaded on a utility trailer.',
                deliveryMethods: ['pickup'],
                imageIndices: [0],
              },
            ],
          } as unknown as T;
        }
        // Refinement call with existingDraftImages
        return {
          assistantReply: 'Updated your listing from its attached photo.',
          action: 'replace_all',
          extractedItems: [
            {
              clientId: 'draft-1',
              existingItemId: 'item-existing-1',
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'good',
              category: 'Home & Furniture',
              name: 'Seasoned Firewood in Bulk Bags',
              description: 'Updated description from inspecting the existing draft photo.',
              deliveryMethods: ['pickup'],
            },
          ],
        } as unknown as T;
      },
    };

    const retryEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      ai: retryVisionAi,
    });

    try {
      const cookie = await signInAndGetCookie(retryEnv.app, 'alice@barter.local', 'barter1234');
      const form = new FormData();
      form.append('file', new Blob([tinyPng], { type: 'image/png' }), '1000037860.png');
      const uploadRes = await retryEnv.app.fetch(
        new Request('http://localhost/api/uploads', {
          method: 'POST',
          headers: { cookie },
          body: form,
        })
      );
      expect(uploadRes.status).toBe(201);
      const uploaded = (await uploadRes.json()) as { url: string; key: string };

      const parseRes = await retryEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            text: '',
            images: [{ url: uploaded.url, key: uploaded.key, name: '1000037860.png', mimeType: 'image/png' }],
          }),
        })
      );
      expect(parseRes.status).toBe(200);
      expect(calls).toHaveLength(2);
      expect(calls[0].tier).toBe('fast');
      expect(calls[1].tier).toBe('frontier');

      const parsed = (await parseRes.json()) as {
        extractedItems: Array<{ name: string; imageUrls?: string[] }>;
      };
      expect(parsed.extractedItems).toHaveLength(1);
      expect(parsed.extractedItems[0].name).toBe('Trailer Load of Split Firewood Bags');
      expect(parsed.extractedItems[0].name).not.toBe('Photographed Item');
      expect(parsed.extractedItems[0].imageUrls).toEqual([uploaded.url]);

      // Refinement with existing draft imageUrls (no body.images) still passes visionImages
      const refineRes = await retryEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            text: 'Identify what is in the photo and update the title',
            currentDrafts: [
              {
                clientId: 'draft-1',
                existingItemId: 'item-existing-1',
                intent: 'offer_trade',
                itemKind: 'physical',
                flexibility: 'category',
                condition: 'good',
                category: 'General',
                name: 'Photographed Item',
                description: 'Item shown in uploaded photo.',
                imageUrls: [uploaded.url],
                estimatedValueTier: 3,
                deliveryMethods: ['public_meetup'],
                specifications: {},
                desiredCategories: [],
                returnWants: [],
              },
            ],
          }),
        })
      );
      expect(refineRes.status).toBe(200);
      expect(calls).toHaveLength(3);
      expect(calls[2].images).toHaveLength(1);
      expect(calls[2].images?.[0]?.base64.length).toBeGreaterThan(10);
      const refinePrompt = JSON.parse(calls[2].prompt) as {
        existingDraftImages?: Array<{ index: number; cardNumber: number; url?: string }>;
      };
      expect(refinePrompt.existingDraftImages).toEqual([
        { index: 0, cardNumber: 1, url: uploaded.url },
      ]);

      const refined = (await refineRes.json()) as {
        extractedItems: Array<{ name: string; imageUrls?: string[] }>;
      };
      expect(refined.extractedItems[0].name).toBe('Seasoned Firewood in Bulk Bags');
      expect(refined.extractedItems[0].imageUrls).toEqual([uploaded.url]);
    } finally {
      await retryEnv.close();
    }
  });
});
