import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import {
  buildGeneralListingImagePrompts,
  renderProceduralListingPng,
} from '../src/core/ai/general-listing-images';
import { createItemWithReturnWants } from '../src/core/domain/guards';
import {
  acceptTrade,
  confirmTradeCompletion,
  proposeTrade,
} from '../src/core/domain/trades';
import { drainPendingJobs } from '../src/core/jobs';
import { findMatchesForItem } from '../src/core/matchers/registry';
import { parseQuickListHeuristic } from '../src/core/quick-list';
import { items, tradeOffers } from '../src/db/schema';

describe('General Listings, Specified Sub-Listings, & Partial Matches/Proposals', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('creates a general listing with inline specified sub-listings and enforces hierarchy guards', async () => {
    const created = await createItemWithReturnWants(env.ports, 'user_alice', {
      intent: 'offer_trade',
      listingScope: 'general',
      parentItemId: null,
      itemKind: 'physical',
      flexibility: 'any',
      condition: 'good',
      category: 'Tools & DIY',
      name: 'Workshop Power Tool Pool (General)',
      description: 'Collection of woodworking tools available individually or in partial swaps.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 5,
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Electronics', 'Music'],
      desiredSummary: 'Open to partial offers for studio accessories or cables',
      returnWants: [],
      subListings: [
        {
          name: 'DeWalt 20V Cordless Orbital Sander',
          category: 'Tools & DIY',
          description: 'Includes two 2Ah batteries and dust bag.',
          specifications: { brand: 'DeWalt' },
          estimatedValueTier: 2,
        },
        {
          name: 'Bosch Plunge Router',
          description: 'Clean 1/4-inch and 1/2-inch collets.',
          specifications: { brand: 'Bosch' },
          estimatedValueTier: 3,
        },
      ],
    });

    expect(created.item.listingScope).toBe('general');
    expect(created.item.parentItemId).toBeNull();
    expect(created.spawnedSubListings).toHaveLength(2);
    for (const sub of created.spawnedSubListings) {
      expect(sub.listingScope).toBe('specific');
      expect(sub.parentItemId).toBe(created.item.id);
      expect(sub.intent).toBe('offer_trade');
    }

    // Cannot nest a general listing under another general listing
    await expect(
      createItemWithReturnWants(env.ports, 'user_alice', {
        intent: 'offer_trade',
        listingScope: 'general',
        parentItemId: created.item.id,
        itemKind: 'physical',
        flexibility: 'any',
        condition: 'good',
        category: 'Tools & DIY',
        name: 'Nested General Pool',
        description: 'Should fail validation.',
        imageUrls: [],
        specifications: {},
        deliveryMethods: ['public_meetup'],
        desiredCategories: [],
        returnWants: [],
        subListings: [],
      })
    ).rejects.toThrow(/cannot be nested/i);

    // Cannot attach a sub-listing to another user's general listing
    await expect(
      createItemWithReturnWants(env.ports, 'user_ben', {
        intent: 'offer_trade',
        listingScope: 'specific',
        parentItemId: created.item.id,
        itemKind: 'physical',
        flexibility: 'category',
        condition: 'good',
        category: 'Tools & DIY',
        name: 'Unauthorized Sub Item',
        description: 'Should fail ownership check.',
        imageUrls: [],
        specifications: {},
        deliveryMethods: ['public_meetup'],
        desiredCategories: [],
        returnWants: [],
        subListings: [],
      })
    ).rejects.toThrow(/own general listing/i);

    // Cannot attach a sub-listing with mismatched intent
    await expect(
      createItemWithReturnWants(env.ports, 'user_alice', {
        intent: 'want',
        listingScope: 'specific',
        parentItemId: created.item.id,
        itemKind: 'physical',
        flexibility: 'category',
        condition: 'not_applicable',
        category: 'Tools & DIY',
        name: 'Mismatched Intent Sub',
        description: 'Should fail intent match check.',
        imageUrls: [],
        specifications: {},
        deliveryMethods: ['public_meetup'],
        desiredCategories: [],
        returnWants: [],
        subListings: [],
      })
    ).rejects.toThrow(/intent must match/i);
  });

  it('supports POST /api/items/:id/sub-listings, GET /api/items filters, and PATCH downgrade guard', async () => {
    const cookieRes = await env.app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@barter.local', password: 'barter1234' }),
    });
    expect(cookieRes.status).toBe(200);
    const cookie = cookieRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookie).toBeTruthy();

    // Add a sub-listing to seeded item_alice_general_studio via API
    const addSubRes = await env.app.request(
      '/api/items/item_alice_general_studio/sub-listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
        },
        body: JSON.stringify({
          name: 'Manfrotto Heavy-Duty Light Stand',
          description: 'Air-cushioned 9ft aluminum studio light stand.',
        }),
      }
    );
    expect(addSubRes.status).toBe(201);
    const addSubJson = (await addSubRes.json()) as {
      item: { id: string; parentItemId: string; listingScope: string; parentItemName: string };
    };
    expect(addSubJson.item.listingScope).toBe('specific');
    expect(addSubJson.item.parentItemId).toBe('item_alice_general_studio');

    // GET parent item includes subListings; GET child includes parentItem
    const parentRes = await env.app.request('/api/items/item_alice_general_studio');
    expect(parentRes.status).toBe(200);
    const parentJson = (await parentRes.json()) as {
      item: { listingScope: string; subListings: Array<{ id: string }> };
    };
    expect(parentJson.item.listingScope).toBe('general');
    expect(parentJson.item.subListings.some((s) => s.id === addSubJson.item.id)).toBe(true);

    const childRes = await env.app.request(`/api/items/${addSubJson.item.id}`);
    expect(childRes.status).toBe(200);
    const childJson = (await childRes.json()) as {
      item: { parentItemId: string; parentItem: { id: string; name: string } | null };
    };
    expect(childJson.item.parentItem?.id).toBe('item_alice_general_studio');

    // Filter by listingScope=general and parentItemId
    const genListRes = await env.app.request('/api/items?listingScope=general');
    const genListJson = (await genListRes.json()) as {
      items: Array<{ id: string; listingScope: string }>;
    };
    expect(genListJson.items.length).toBeGreaterThanOrEqual(2);
    expect(genListJson.items.every((it) => it.listingScope === 'general')).toBe(true);

    const subListRes = await env.app.request(
      '/api/items?parentItemId=item_alice_general_studio'
    );
    const subListJson = (await subListRes.json()) as {
      items: Array<{ id: string; parentItemId: string }>;
    };
    expect(subListJson.items.every((it) => it.parentItemId === 'item_alice_general_studio')).toBe(
      true
    );

    // Attempting to downgrade a general listing with attached sub-listings returns 409
    const downgradeRes = await env.app.request('/api/items/item_alice_general_studio', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ listingScope: 'specific' }),
    });
    expect(downgradeRes.status).toBe(409);
  });

  it('produces partial and sub_listing match scopes without lowball-capping general listings', async () => {
    // Create a Tier 1 specific want from Diego for a softbox / studio lighting
    const diegoWant = await createItemWithReturnWants(env.ports, 'user_diego', {
      intent: 'want',
      listingScope: 'specific',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Photography',
      name: 'Studio Softbox or Lighting Accessory',
      description: 'Looking for a studio softbox, light stand, or Bowens diffusion gear.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 1,
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: [],
      returnWants: [],
      subListings: [],
    });

    await drainPendingJobs(env.ports, 20);

    const res = await findMatchesForItem(env.ports, diegoWant.item.id, {
      viewerUserId: 'user_diego',
      minScore: 0.35,
    });

    const generalMatch = res.matches.find(
      (m) => m.candidateItem.id === 'item_alice_general_studio'
    );
    expect(generalMatch).toBeDefined();
    expect(generalMatch!.matchScope).toBe('partial');
    expect(generalMatch!.signals.p_fairness).toBeGreaterThanOrEqual(0.85);
    expect(generalMatch!.finalScore).toBeGreaterThanOrEqual(0.45);

    const subMatch = res.matches.find((m) => m.candidateItem.id === 'item_alice_sub_softbox');
    expect(subMatch).toBeDefined();
    expect(subMatch!.matchScope).toBe('sub_listing');
  });

  it('keeps general listings available across multiple accepted & completed partial proposals, while exclusively locking sub-listings', async () => {
    const db = env.ports.db.drizzle;

    // Create two specific offers from Ben and Diego to trade for slices of Alice's general studio pool
    const benOffer = await createItemWithReturnWants(env.ports, 'user_ben', {
      intent: 'offer_trade',
      listingScope: 'specific',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Music',
      name: 'XLR Studio Cable Bundle',
      description: 'Four braided 15ft XLR microphone cables.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 2,
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Photography'],
      returnWants: [],
      subListings: [],
    });

    const diegoOffer = await createItemWithReturnWants(env.ports, 'user_diego', {
      intent: 'offer_trade',
      listingScope: 'specific',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Photography',
      name: '5-in-1 Collapsible Reflector',
      description: '43-inch multi-disc studio reflector with carrying case.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 1,
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Photography'],
      returnWants: [],
      subListings: [],
    });

    // Propose TWO concurrent partial swaps against item_alice_general_studio
    const prop1 = await proposeTrade(env.ports, 'user_ben', {
      title: 'Partial Swap 1: Light Stand Slice',
      proposalKind: 'partial',
      legs: [
        {
          fromUserId: 'user_ben',
          toUserId: 'user_alice',
          itemId: benOffer.item.id,
          wantItemId: 'item_alice_general_studio',
        },
        {
          fromUserId: 'user_alice',
          toUserId: 'user_ben',
          itemId: 'item_alice_general_studio',
          wantItemId: benOffer.item.id,
          isPartial: true,
          specifiedScope: '1x C-stand + sandbag only',
        },
      ],
    });
    expect(prop1.ok).toBe(true);
    expect(prop1.trade.proposalKind).toBe('partial');

    const prop2 = await proposeTrade(env.ports, 'user_diego', {
      title: 'Partial Swap 2: Diffusion Panel Slice',
      proposalKind: 'partial',
      legs: [
        {
          fromUserId: 'user_diego',
          toUserId: 'user_alice',
          itemId: diegoOffer.item.id,
          wantItemId: 'item_alice_general_studio',
        },
        {
          fromUserId: 'user_alice',
          toUserId: 'user_diego',
          itemId: 'item_alice_general_studio',
          wantItemId: diegoOffer.item.id,
          isPartial: true,
          specifiedScope: 'Diffusion scrim panel only',
        },
      ],
    });
    expect(prop2.ok).toBe(true);

    // Alice accepts Partial Swap 1 -> Ben's specific item locks to 'pending',
    // Alice's general listing remains 'available', and Partial Swap 2 is NOT auto-cancelled!
    const acc1 = await acceptTrade(env.ports, prop1.trade.id, 'user_alice');
    expect(acc1.ok).toBe(true);
    expect(acc1.tradeStatus).toBe('accepted');

    const [benItemAfterAcc1] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, benOffer.item.id));
    expect(benItemAfterAcc1.status).toBe('pending');

    const [generalAfterAcc1] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, 'item_alice_general_studio'));
    expect(generalAfterAcc1.status).toBe('available');

    const [prop2AfterAcc1] = await db
      .select({ status: tradeOffers.status })
      .from(tradeOffers)
      .where(eq(tradeOffers.id, prop2.trade.id));
    expect(prop2AfterAcc1.status).toBe('pending');

    // Alice can ALSO accept Partial Swap 2 simultaneously!
    const acc2 = await acceptTrade(env.ports, prop2.trade.id, 'user_alice');
    expect(acc2.ok).toBe(true);
    expect(acc2.tradeStatus).toBe('accepted');

    // Complete Partial Swap 1 -> Ben's specific item becomes 'traded', general pool stays 'available'
    await confirmTradeCompletion(env.ports, prop1.trade.id, 'user_ben');
    const comp1 = await confirmTradeCompletion(env.ports, prop1.trade.id, 'user_alice');
    expect(comp1.tradeStatus).toBe('completed');

    const [benItemDone] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, benOffer.item.id));
    expect(benItemDone.status).toBe('traded');

    const [generalDone] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, 'item_alice_general_studio'));
    expect(generalDone.status).toBe('available');

    // Now test claiming a SPECIFIED sub-listing via subItemId -> locks ONLY the sub-listing
    const diegoSubOffer = await createItemWithReturnWants(env.ports, 'user_diego', {
      intent: 'offer_trade',
      listingScope: 'specific',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Music',
      name: 'Shure Microphone Boom Stand',
      description: 'Sturdy tripod boom stand for studio recording.',
      imageUrls: [],
      specifications: {},
      estimatedValueTier: 2,
      deliveryMethods: ['public_meetup'],
      desiredCategories: ['Photography'],
      returnWants: [],
      subListings: [],
    });

    const subProp = await proposeTrade(env.ports, 'user_diego', {
      title: 'Claim Specified Softbox Sub-Listing',
      legs: [
        {
          fromUserId: 'user_diego',
          toUserId: 'user_alice',
          itemId: diegoSubOffer.item.id,
          wantItemId: 'item_alice_sub_softbox',
        },
        {
          fromUserId: 'user_alice',
          toUserId: 'user_diego',
          itemId: 'item_alice_general_studio',
          subItemId: 'item_alice_sub_softbox',
          wantItemId: diegoSubOffer.item.id,
        },
      ],
    });
    expect(subProp.ok).toBe(true);

    const subAcc = await acceptTrade(env.ports, subProp.trade.id, 'user_alice');
    expect(subAcc.ok).toBe(true);
    expect(subAcc.tradeStatus).toBe('accepted');

    const [softboxPending] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, 'item_alice_sub_softbox'));
    expect(softboxPending.status).toBe('pending');

    const [generalStillOpen] = await db
      .select({ status: items.status })
      .from(items)
      .where(eq(items.id, 'item_alice_general_studio'));
    expect(generalStillOpen.status).toBe('available');
  });

  it('infers general listing scope in Quick-List heuristic', () => {
    const parsed = parseQuickListHeuristic(
      'Offering a general listing of assorted photography light stands and reflectors, open to partial trades'
    );
    expect(parsed.extractedItems.length).toBeGreaterThanOrEqual(1);
    expect(parsed.extractedItems[0].listingScope).toBe('general');
  });

  it('builds distinct currency-free image prompts and valid procedural PNGs', () => {
    const prompts = buildGeneralListingImagePrompts({
      title: 'Studio Lighting Pool $250 value',
      category: 'Photography',
      description: 'Includes stands, diffusers, and softboxes.',
      intent: 'offer_trade',
      itemKind: 'physical',
      subListingNames: ['Aputure Light Dome', 'C-Stand'],
      style: 'flat_lay',
      customHint: 'warm wooden table',
      count: 3,
    });
    expect(prompts).toHaveLength(3);
    const uniquePrompts = new Set(prompts.map((p) => p.prompt));
    expect(uniquePrompts.size).toBe(3);
    for (const p of prompts) {
      expect(p.prompt).toContain('Photography');
      expect(p.prompt).toContain('Aputure Light Dome');
      expect(p.prompt).toContain('warm wooden table');
      expect(p.prompt).not.toContain('$');
      expect(p.prompt).toMatch(/no currency symbols/i);
    }

    const png = renderProceduralListingPng({
      title: 'Studio Lighting Pool',
      category: 'Photography',
      style: 'flat_lay',
      variantIndex: 0,
    });
    expect(png.mimeType).toBe('image/png');
    expect(Array.from(png.bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.base64.length).toBeGreaterThan(100);
  });

  it('supports POST /api/items/generate-images with auth guard, offline fallback, upload round-trip, and mock AI provider', async () => {
    // Unauthenticated request rejected with 401
    const unauthRes = await env.app.request('/api/items/generate-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Tool Pool',
        category: 'Tools & DIY',
        style: 'studio_photo',
        count: 2,
      }),
    });
    expect(unauthRes.status).toBe(401);

    // Sign in as Alice
    const loginRes = await env.app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email: 'alice@barter.local', password: 'barter1234' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie')?.split(';')[0] ?? '';

    // Offline fallback returns valid PNG data URLs
    const genRes = await env.app.request('/api/items/generate-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Camera & Lighting Kit',
        category: 'Photography',
        description: 'Assorted stands and diffusers',
        subListingNames: ['Softbox', 'Boom Arm'],
        style: 'flat_lay',
        count: 3,
      }),
    });
    expect(genRes.status).toBe(200);
    const genBody = (await genRes.json()) as {
      provider: string;
      candidates: Array<{
        id: string;
        label: string;
        mimeType: string;
        dataUrl: string;
        provider: string;
        isFallback: boolean;
      }>;
    };
    expect(genBody.candidates).toHaveLength(3);
    expect(genBody.provider).toBe('local_canvas_fallback');
    expect(genBody.candidates[0].mimeType).toBe('image/png');
    expect(genBody.candidates[0].dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(genBody.candidates[0].isFallback).toBe(true);

    // Upload the first selected candidate through POST /api/uploads
    const base64 = genBody.candidates[0].dataUrl.split(',')[1];
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: 'image/png' }), 'selected-1.png');
    const uploadRes = await env.app.request('/api/uploads', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as { url: string; key: string };
    expect(uploaded.url).toContain('/api/uploads/');

    // Mock AI provider invoking ports.ai.generateImage
    const mockPng = renderProceduralListingPng({
      title: 'Mock',
      category: 'Music',
      style: 'minimal_graphic',
      variantIndex: 1,
    });
    const mockCalls: string[] = [];
    const aiEnv = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      ai: {
        providerName: 'mock_image_ai',
        isAvailable: () => true,
        embed: async (texts) => texts.map(() => Array(384).fill(0)),
        completeJSON: async () => null,
        generateImage: async (req) => {
          mockCalls.push(req.prompt);
          return {
            base64: mockPng.base64,
            mimeType: 'image/png',
            provider: 'mock_image_ai',
            model: 'mock-flux-1',
          };
        },
      },
    });
    try {
      const mockLogin = await aiEnv.app.request('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
        body: JSON.stringify({ email: 'alice@barter.local', password: 'barter1234' }),
      });
      const mockCookie = mockLogin.headers.get('set-cookie')?.split(';')[0] ?? '';
      const mockGenRes = await aiEnv.app.request('/api/items/generate-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mockCookie },
        body: JSON.stringify({
          title: 'Synth Gear Pool',
          category: 'Music & Audio',
          style: 'studio_photo',
          count: 2,
        }),
      });
      expect(mockGenRes.status).toBe(200);
      const mockBody = (await mockGenRes.json()) as {
        provider: string;
        candidates: Array<{ provider: string; model: string; isFallback: boolean }>;
      };
      expect(mockCalls).toHaveLength(2);
      expect(mockBody.provider).toBe('mock_image_ai');
      expect(mockBody.candidates.every((c) => !c.isFallback && c.model === 'mock-flux-1')).toBe(true);
    } finally {
      await aiEnv.close();
    }
  });
});
