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

  it('splits multi-item conversational prompts into standalone offers, wants, and gifts', () => {
    const res = parseQuickListHeuristic(
      'Offering a Keychron Q1 mechanical keyboard (like new) and looking for an ergonomic mouse or USB-C audio interface. Also gifting an old desk lamp.'
    );
    expect(res.extractedItems).toHaveLength(4);

    const offer = res.extractedItems[0];
    expect(offer.intent).toBe('offer_trade');
    expect(offer.condition).toBe('like_new');
    expect(offer.specifications.brand).toBe('Keychron');
    expect(offer.returnWants).toEqual([]);
    expect(offer.desiredCategories).toEqual([]);
    expect(offer.desiredSummary).toBeUndefined();

    const want1 = res.extractedItems[1];
    expect(want1.intent).toBe('want');
    expect(want1.name.toLowerCase()).toContain('ergonomic mouse');
    expect(want1.returnWants).toEqual([]);

    const want2 = res.extractedItems[2];
    expect(want2.intent).toBe('want');
    expect(want2.name.toLowerCase()).toContain('audio interface');
    expect(want2.returnWants).toEqual([]);

    const gift = res.extractedItems[3];
    expect(gift.intent).toBe('offer_gift');
    expect(gift.flexibility).toBe('any');
    expect(gift.returnWants).toEqual([]);
    expect(gift.estimatedValueTier).toBe(1);
  });

  it('promotes LLM-returned offer_trade returnWants into standalone want cards while stripping gift returnWants', () => {
    const normalized = normalizeQuickListResponse(
      {
        assistantReply: 'Drafted your keyboard offer.',
        extractedItems: [
          {
            intent: 'offer_trade',
            category: 'Electronics',
            name: 'Keychron Q1 Keyboard',
            description: 'Tactile mechanical keyboard in like-new condition.',
            returnWants: [
              { name: 'Studio monitors', category: 'Music & Audio' },
              { name: 'Gravel bike', category: 'Sports & Outdoors' },
            ],
            desiredCategories: ['Music & Audio'],
            desiredSummary: 'Studio monitors or gravel bike',
          },
          {
            intent: 'offer_gift',
            category: 'Home & Furniture',
            name: 'Desk Lamp',
            description: 'Working LED desk lamp.',
            returnWants: [{ name: 'Should never be promoted', category: 'General' }],
          },
        ],
      },
      'Offering Keychron Q1 for studio monitors or gravel bike, also gifting desk lamp'
    );

    expect(normalized).not.toBeNull();
    expect(normalized!.extractedItems).toHaveLength(4);
    expect(normalized!.extractedItems[0].intent).toBe('offer_trade');
    expect(normalized!.extractedItems[0].returnWants).toEqual([]);
    expect(normalized!.extractedItems[0].desiredCategories).toEqual([]);
    expect(normalized!.extractedItems[0].desiredSummary).toBeUndefined();

    const wants = normalized!.extractedItems.filter((it) => it.intent === 'want');
    expect(wants.map((w) => w.name.toLowerCase())).toEqual(['studio monitors', 'gravel bike']);
    expect(wants.every((w) => w.returnWants.length === 0)).toBe(true);

    const gift = normalized!.extractedItems.find((it) => it.intent === 'offer_gift');
    expect(gift).toBeDefined();
    expect(gift!.returnWants).toEqual([]);
    expect(
      normalized!.extractedItems.some((it) => it.name.toLowerCase().includes('never be promoted'))
    ).toBe(false);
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

  it('avoids bogus size specs on generic adjectives, infers canonical categories, strips bullets, and applies delivery overrides', () => {
    const firewood = parseQuickListHeuristic(
      '- A trailer loaded with large white bags of firewood or mulch'
    );
    expect(firewood.extractedItems).toHaveLength(1);
    expect(firewood.extractedItems[0].name.startsWith('-')).toBe(false);
    expect(firewood.extractedItems[0].category).toBe('Garden & Outdoors');
    expect(firewood.extractedItems[0].specifications.size).toBeUndefined();

    const produce = parseQuickListHeuristic(
      '1. Wanting hazelnuts, fresh fruits, fresh vegetables'
    );
    expect(produce.extractedItems).toHaveLength(1);
    expect(produce.extractedItems[0].intent).toBe('want');
    expect(produce.extractedItems[0].category).toBe('Food & Grocery');
    expect(produce.extractedItems[0].listingScope).toBe('general');

    const jacket = parseQuickListHeuristic('Patagonia jacket size large');
    expect(jacket.extractedItems[0].specifications).toMatchObject({
      brand: 'Patagonia',
      size: 'L',
    });

    const withDefaults = parseQuickListHeuristic('Ceramic pour-over kettle in good condition', {
      defaultDeliveryMethods: ['local_delivery', 'ship'],
      defaultLocation: {
        locationId: 'loc-1',
        label: 'Studio',
        displayArea: 'Whangamata',
        lat: -37.21,
        lng: 175.87,
      },
      savedLocations: [
        {
          locationId: 'loc-1',
          label: 'Studio',
          displayArea: 'Whangamata',
          lat: -37.21,
          lng: 175.87,
        },
      ],
    });
    expect(withDefaults.extractedItems[0].deliveryMethods).toEqual(['local_delivery', 'ship']);
    expect(withDefaults.extractedItems[0].locations).toEqual([
      expect.objectContaining({ locationId: 'loc-1', displayArea: 'Whangamata' }),
    ]);

    const overridden = parseQuickListHeuristic('Ceramic pour-over kettle, pickup only', {
      defaultDeliveryMethods: ['local_delivery', 'ship'],
    });
    expect(overridden.extractedItems[0].deliveryMethods).toEqual(['pickup']);

    const promptJson = JSON.parse(
      buildQuickListUserPrompt({
        text: 'Ceramic kettle',
        userDefaults: {
          defaultDeliveryMethods: ['local_delivery', 'ship'],
          tradeTiming: 'simultaneous',
          locationSensitive: true,
        },
      })
    ) as { userDefaultPreferences?: Record<string, unknown> };
    expect(promptJson.userDefaultPreferences).toMatchObject({
      defaultDeliveryMethods: ['local_delivery', 'ship'],
      tradeTiming: 'simultaneous',
      locationSensitive: true,
    });
  });

  it('honors saved user default preferences in Quick-List parse (heuristic & AI) and commit without clobbering manual edits', async () => {
    const calls: StructuredLLMRequest[] = [];
    const mockAi: PlatformAIPort = {
      providerName: 'mock-defaults',
      isAvailable: () => true,
      async embed(texts) {
        return texts.map(embedTextDeterministic);
      },
      async completeJSON<T>(opts: StructuredLLMRequest) {
        calls.push(opts);
        const isPickupOnly = opts.prompt.toLowerCase().includes('pickup only');
        return {
          assistantReply: 'Drafted your listing.',
          extractedItems: [
            {
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'good',
              category: 'Garden & Outdoors',
              name: isPickupOnly ? 'Heavy Cast Iron Firepit' : 'Cedar Planter Box',
              description: isPickupOnly
                ? 'Heavy patio firepit, pickup only.'
                : 'Handcrafted cedar planter box ready for herbs.',
              specifications: {},
              // Deliberately include ship+pickup so we verify explicit pickup only and default overrides
              deliveryMethods: ['public_meetup', 'pickup', 'ship'],
            },
          ],
        } as T;
      },
    };

    const prefEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      ai: mockAi,
    });
    try {
      const cookie = await signInAndGetCookie(prefEnv.app, 'alice@barter.local', 'barter1234');

      // Configure default delivery methods, locationNotes, and a saved default location
      const patchRes = await prefEnv.app.fetch(
        new Request('http://localhost/api/me', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            logisticsPreferences: {
              locationSensitive: true,
              maxDistanceKm: 40,
              locationNotes: 'Weekdays after 5pm please',
              defaultDeliveryMethods: ['local_delivery', 'ship'],
            },
          }),
        })
      );
      expect(patchRes.status).toBe(200);

      const locRes = await prefEnv.app.fetch(
        new Request('http://localhost/api/me/locations', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            label: 'Workshop',
            displayArea: 'Whangamata',
            lat: -37.21,
            lng: 175.87,
            isDefault: true,
          }),
        })
      );
      expect([200, 201]).toContain(locRes.status);

      // 1. AI parse without delivery mentions applies defaults and passes userDefaultPreferences in prompt
      const parseDefaultRes = await prefEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ text: 'Cedar planter box in good shape' }),
        })
      );
      expect(parseDefaultRes.status).toBe(200);
      const parsedDefault = (await parseDefaultRes.json()) as {
        extractedItems: Array<{
          name: string;
          deliveryMethods: string[];
          locations?: Array<{ displayArea: string }>;
        }>;
      };
      expect(parsedDefault.extractedItems[0].deliveryMethods).toEqual(['local_delivery', 'ship']);
      expect(parsedDefault.extractedItems[0].locations?.[0]?.displayArea).toBe('Whangamata');
      const promptPayload = JSON.parse(calls[0].prompt) as {
        userDefaultPreferences?: { defaultDeliveryMethods?: string[] };
      };
      expect(promptPayload.userDefaultPreferences?.defaultDeliveryMethods).toEqual([
        'local_delivery',
        'ship',
      ]);

      // 2. Explicit "pickup only" overrides user default delivery methods
      const parseOverrideRes = await prefEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ text: 'Heavy cast iron firepit, pickup only' }),
        })
      );
      expect(parseOverrideRes.status).toBe(200);
      const parsedOverride = (await parseOverrideRes.json()) as {
        extractedItems: Array<{ deliveryMethods: string[] }>;
      };
      expect(parsedOverride.extractedItems[0].deliveryMethods).toEqual(['pickup']);

      // 3. Commit preserves manual deliveryMethods edit AND applies default logisticsNotes for new items
      const commitRes = await prefEnv.app.fetch(
        new Request('http://localhost/api/quick-list/commit', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            items: [
              {
                ...parsedDefault.extractedItems[0],
                deliveryMethods: ['public_meetup'],
              },
            ],
            saveAsProject: false,
          }),
        })
      );
      expect([200, 201]).toContain(commitRes.status);
      const committed = (await commitRes.json()) as {
        createdItems: Array<{ deliveryMethods: string[]; logisticsNotes: string | null }>;
      };
      expect(committed.createdItems[0].deliveryMethods).toEqual(['public_meetup']);
      expect(committed.createdItems[0].logisticsNotes).toBe('Weekdays after 5pm please');
    } finally {
      await prefEnv.close();
    }

    // 4. Heuristic mode (no AI) also honors defaults via API
    const heurEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
    });
    try {
      const cookie = await signInAndGetCookie(heurEnv.app, 'alice@barter.local', 'barter1234');
      await heurEnv.app.fetch(
        new Request('http://localhost/api/me', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({
            logisticsPreferences: {
              locationSensitive: true,
              maxDistanceKm: 30,
              locationNotes: 'Curbside ok',
              defaultDeliveryMethods: ['local_delivery', 'ship'],
            },
          }),
        })
      );
      const heurRes = await heurEnv.app.fetch(
        new Request('http://localhost/api/quick-list/parse', {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie },
          body: JSON.stringify({ text: 'Handcrafted oak stool' }),
        })
      );
      expect(heurRes.status).toBe(200);
      const heurBody = (await heurRes.json()) as {
        extractedItems: Array<{ deliveryMethods: string[] }>;
      };
      expect(heurBody.extractedItems[0].deliveryMethods).toEqual(['local_delivery', 'ship']);
    } finally {
      await heurEnv.close();
    }
  });

  it('requires a real name for saveAsProject and supports attaching Quick-List items to an existing project', async () => {
    const aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    const benCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');
    const draft = parseQuickListHeuristic('Walnut guitar stand in good condition').extractedItems[0];

    // 1. Rejects saveAsProject: true when projectName is missing or blank (never creates "Quick-List Bundle")
    const missingNameRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          items: [draft],
          saveAsProject: true,
          projectName: '   ',
          projectVisibility: 'private',
        }),
      })
    );
    expect(missingNameRes.status).toBe(400);

    const projectsAfterReject = await env.app.fetch(
      new Request('http://localhost/api/projects', { headers: { cookie: aliceCookie } })
    );
    const projectsJson = (await projectsAfterReject.json()) as {
      projects: Array<{ name: string }>;
    };
    expect(projectsJson.projects.some((p) => p.name === 'Quick-List Bundle')).toBe(false);

    // 2. Returns 404 for nonexistent projectId
    const missingProjRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          items: [draft],
          saveAsProject: false,
          projectId: '00000000-0000-0000-0000-000000000000',
        }),
      })
    );
    expect(missingProjRes.status).toBe(404);

    // 3. Returns 403 when another user tries to attach to Alice's private project
    const createPrivRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: 'Alice Private Studio Plan',
          description: 'Just for testing permissions',
          visibility: 'private',
        }),
      })
    );
    expect(createPrivRes.status).toBe(201);
    const privProj = ((await createPrivRes.json()) as { project: { id: string; name: string } })
      .project;

    const benForbiddenRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({
          items: [draft],
          saveAsProject: false,
          projectId: privProj.id,
        }),
      })
    );
    expect(benForbiddenRes.status).toBe(403);

    // 4. Attaches newly created item AND updated existing item to Alice's existing project
    const createItemRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          items: [draft],
          saveAsProject: false,
          projectId: privProj.id,
        }),
      })
    );
    expect(createItemRes.status).toBe(201);
    const createdBody = (await createItemRes.json()) as {
      createdItems: Array<{ id: string }>;
      project: { id: string; name: string; itemCount: number; uniqueOwnerCount: number } | null;
    };
    expect(createdBody.project?.id).toBe(privProj.id);
    expect(createdBody.project?.itemCount).toBe(1);
    expect(createdBody.project?.uniqueOwnerCount).toBe(1);

    const existingUpdateRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          items: [
            {
              ...draft,
              existingItemId: createdBody.createdItems[0].id,
              name: 'Walnut Guitar Stand (Refined)',
            },
          ],
          saveAsProject: false,
          projectId: privProj.id,
        }),
      })
    );
    expect(existingUpdateRes.status).toBe(200);
    const updatedBody = (await existingUpdateRes.json()) as {
      updatedItems: Array<{ id: string; name: string }>;
      project: { id: string; itemCount: number } | null;
    };
    expect(updatedBody.updatedItems[0].name).toBe('Walnut Guitar Stand (Refined)');
    expect(updatedBody.project?.itemCount).toBe(1);

    // Also attach a second new item to confirm itemCount increments accurately
    const secondDraft = parseQuickListHeuristic('Maple capo in like new condition').extractedItems[0];
    const attachSecondRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          items: [secondDraft],
          saveAsProject: false,
          projectId: privProj.id,
        }),
      })
    );
    expect(attachSecondRes.status).toBe(201);
    const secondBody = (await attachSecondRes.json()) as {
      project: { id: string; itemCount: number } | null;
    };
    expect(secondBody.project?.itemCount).toBe(2);
  });
});
