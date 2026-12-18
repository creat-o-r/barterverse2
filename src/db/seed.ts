import { createHash, scryptSync } from 'node:crypto';
import { GOLDEN_FIXTURES } from '../../tests/golden/fixtures';
import { buildItemEmbeddingText, embedTextDeterministic } from '../core/ai/embeddings';
import {
  DEFAULT_LOGISTICS_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ListingScope,
} from '../core/domain/types';
import { checkStage1Eligibility, type CandidateItemRecord } from '../core/matchers/stage1-2';
import {
  BUILTIN_SERVER_STRATEGIES,
  detHybridRrfStrategy,
  type ScorePairInput,
} from '../core/matchers/strategies';
import type { AppPorts } from '../core/ports';
import {
  account,
  chatMessages,
  chatThreads,
  collabEntries,
  collabRoleClaims,
  collabVotes,
  goldenFixtures,
  items,
  matchEdges,
  matcherStrategies,
  projectItems,
  projectMembers,
  projects,
  tradeLegs,
  tradeOffers,
  tradeParticipants,
  user,
  userLocations,
} from './schema';

// Precomputed r=8 scrypt hash for 'barter1234' so edge seeding uses 0 ms CPU on Workers Free
const DEMO_PASSWORD_HASH =
  '62617274657276657273653264656d6f:841fca71e630bcaa9f25e80333103397a89a829dd8550c6137a9934d8065ba815af5e96c1c96d56c34bb73da743646d836e673c3a1a9a0b92a24093a289f967c';

/**
 * Better Auth-compatible scrypt password hashing (`saltHex:keyHex`).
 */
export function hashBetterAuthPassword(password: string, seedTag: string): string {
  const saltHex = createHash('sha256').update(`bv2:${seedTag}`).digest('hex').slice(0, 32);
  const derived = scryptSync(password.normalize('NFKC'), saltHex, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  });
  return `${saltHex}:${derived.toString('hex')}`;
}

interface SeedItemDef {
  id: string;
  ownerId: string;
  intent: ItemIntent;
  listingScope?: ListingScope;
  parentItemId?: string | null;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  specifications: Record<string, string>;
  estimatedValueTier: number;
  locationId: string;
  lat: number;
  lng: number;
  displayArea: string;
  deliveryMethods: DeliveryMethod[];
  desiredCategories: string[];
  desiredSummary: string | null;
  linkedOfferId: string | null;
}

export async function seedDatabase(ports: AppPorts): Promise<{
  seeded: boolean;
  users: number;
  items: number;
  fixtures: number;
}> {
  const db = ports.db.drizzle;
  const now = new Date();

  // 1. Matcher Strategies (single batched insert)
  await db
    .insert(matcherStrategies)
    .values(
      BUILTIN_SERVER_STRATEGIES.map((s) => ({
        id: s.id,
        version: s.version,
        label: s.label,
        kind: s.kind,
        costTier: s.costTier,
        status: 'active' as const,
        weightsJson: s.defaultWeights,
        calibrationJson: s.defaultCalibration,
        metricsJson: {},
        alphaSuccess: s.id === 'det_hybrid_rrf@v1' ? 4 : 2,
        betaFailure: 1,
        updatedAt: now,
      }))
    )
    .onConflictDoNothing();

  // 2. Golden Benchmark Fixtures (single batched insert)
  if (GOLDEN_FIXTURES.length > 0) {
    await db
      .insert(goldenFixtures)
      .values(
        GOLDEN_FIXTURES.map((gf) => ({
          id: gf.id,
          name: gf.name,
          category: gf.category,
          fixtureJson: gf,
          source: 'builtin' as const,
        }))
      )
      .onConflictDoNothing();
  }

  // 3. Demo Users + Better Auth Credential Accounts
  const demoUsers = [
    {
      id: 'user_alice',
      name: 'Alice Chen',
      email: 'alice@barter.local',
      role: 'user' as const,
      bio: 'Photographer and home barista trading camera gear & studio equipment.',
      ratingAvg: 4.9,
      ratingsCount: 8,
      tradesCompleted: 8,
    },
    {
      id: 'user_ben',
      name: 'Ben Alvarez',
      email: 'ben@barter.local',
      role: 'user' as const,
      bio: 'Licensed electrician building a home recording space in the East Bay.',
      ratingAvg: 4.8,
      ratingsCount: 5,
      tradesCompleted: 5,
    },
    {
      id: 'user_chloe',
      name: 'Chloe Park',
      email: 'chloe@barter.local',
      role: 'user' as const,
      bio: 'Audio engineer & acoustic designer sharing studio gear.',
      ratingAvg: 5.0,
      ratingsCount: 4,
      tradesCompleted: 4,
    },
    {
      id: 'user_diego',
      name: 'Diego Morales',
      email: 'diego@barter.local',
      role: 'user' as const,
      bio: 'Product designer trading furniture and tech in Mission District.',
      ratingAvg: 4.7,
      ratingsCount: 2,
      tradesCompleted: 2,
    },
    {
      id: 'user_admin',
      name: 'BarterVerse Admin',
      email: 'admin@barter.local',
      role: 'admin' as const,
      bio: 'Marketplace trust, safety, and matcher evaluation lead.',
      ratingAvg: 5.0,
      ratingsCount: 1,
      tradesCompleted: 3,
    },
  ];

  await db
    .insert(user)
    .values(
      demoUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: true,
        bio: u.bio,
        role: u.role,
        privacy: 'public' as const,
        ratingAvg: u.ratingAvg,
        ratingsCount: u.ratingsCount,
        tradesCompleted: u.tradesCompleted,
        preferences: DEFAULT_USER_PREFERENCES,
        logisticsPreferences: DEFAULT_LOGISTICS_PREFERENCES,
        preferredMatcherStrategy: 'auto',
      }))
    )
    .onConflictDoNothing();

  await db
    .insert(account)
    .values(
      demoUsers.map((u) => ({
        id: `acc_${u.id}`,
        userId: u.id,
        accountId: u.id,
        providerId: 'credential',
        password: DEMO_PASSWORD_HASH,
      }))
    )
    .onConflictDoNothing();

  // 4. User Locations
  const locations = [
    {
      id: 'loc_alice_sf',
      userId: 'user_alice',
      label: 'Mission Studio',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      isDefault: true,
    },
    {
      id: 'loc_ben_oak',
      userId: 'user_ben',
      label: 'Temescal Workshop',
      lat: 37.8342,
      lng: -122.2636,
      displayArea: 'Temescal, Oakland',
      isDefault: true,
    },
    {
      id: 'loc_chloe_soma',
      userId: 'user_chloe',
      label: 'SoMa Sound Lab',
      lat: 37.7785,
      lng: -122.4056,
      displayArea: 'SoMa, SF',
      isDefault: true,
    },
    {
      id: 'loc_diego_sf',
      userId: 'user_diego',
      label: 'Hayes Valley Loft',
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      isDefault: true,
    },
  ];

  await db.insert(userLocations).values(locations).onConflictDoNothing();

  // 5. 14 Rich Seed Items (including 3-way cycle Alice -> Chloe -> Ben -> Alice, direct swaps, gift foam, negation & mount traps)
  const seedItems: SeedItemDef[] = [
    // --- 3-way cycle items (Alice -> Chloe -> Ben -> Alice) ---
    {
      id: 'item_alice_lens',
      ownerId: 'user_alice',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Photography',
      name: 'Sony FE 50mm f/1.8 E-mount Lens',
      description: 'Sharp full-frame Sony E-mount 50mm prime lens with hood and caps.',
      specifications: { mount: 'Sony E', focalLength: '50mm' },
      estimatedValueTier: 3,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Services', 'Tools'],
      desiredSummary: 'Licensed electrician studio circuit wiring',
      linkedOfferId: null,
    },
    {
      id: 'item_alice_want_wiring',
      ownerId: 'user_alice',
      intent: 'want',
      itemKind: 'service',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Services',
      name: 'Licensed Electrician Studio Wiring',
      description: 'Looking for a licensed electrician for 4 hours of studio outlet and circuit wiring.',
      specifications: { license: 'required' },
      estimatedValueTier: 3,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['local_delivery', 'public_meetup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: 'item_alice_lens',
    },
    {
      id: 'item_chloe_panels',
      ownerId: 'user_chloe',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Music',
      name: 'Studio Acoustic Isolation Panels (6-Pack)',
      description: 'Wood-framed broadband studio acoustic soundproofing panels for mixing rooms.',
      specifications: { dimensions: '24x48 in', count: '6' },
      estimatedValueTier: 3,
      locationId: 'loc_chloe_soma',
      lat: 37.7785,
      lng: -122.4056,
      displayArea: 'SoMa, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Photography'],
      desiredSummary: 'Sony E-mount 50mm prime lens',
      linkedOfferId: null,
    },
    {
      id: 'item_chloe_want_lens',
      ownerId: 'user_chloe',
      intent: 'want',
      itemKind: 'physical',
      flexibility: 'strict',
      condition: 'not_applicable',
      category: 'Photography',
      name: 'Sony E-mount 50mm Prime Lens',
      description: 'Seeking a Sony E-mount 50mm mirrorless prime lens for A7 series camera.',
      specifications: { mount: 'Sony E' },
      estimatedValueTier: 3,
      locationId: 'loc_chloe_soma',
      lat: 37.7785,
      lng: -122.4056,
      displayArea: 'SoMa, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: 'item_chloe_panels',
    },
    {
      id: 'item_ben_wiring',
      ownerId: 'user_ben',
      intent: 'offer_trade',
      itemKind: 'service',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Services',
      name: 'Licensed Electrician Wiring Service (4h)',
      description: 'Licensed electrician offering 4 hours of residential or studio electrical wiring, breaker, and outlet installation.',
      specifications: { license: 'C-10', hours: '4' },
      estimatedValueTier: 3,
      locationId: 'loc_ben_oak',
      lat: 37.8342,
      lng: -122.2636,
      displayArea: 'Temescal, Oakland',
      deliveryMethods: ['local_delivery', 'public_meetup'],
      desiredCategories: ['Music'],
      desiredSummary: 'Studio acoustic isolation panels',
      linkedOfferId: null,
    },
    {
      id: 'item_ben_want_panels',
      ownerId: 'user_ben',
      intent: 'want',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Music',
      name: 'Studio Acoustic Isolation Panels',
      description: 'Looking for studio acoustic panels or soundproofing treatment for vocal booth.',
      specifications: {},
      estimatedValueTier: 3,
      locationId: 'loc_ben_oak',
      lat: 37.8342,
      lng: -122.2636,
      displayArea: 'Temescal, Oakland',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: 'item_ben_wiring',
    },

    // --- Direct 2-way swap items (Alice <-> Diego) ---
    {
      id: 'item_alice_espresso',
      ownerId: 'user_alice',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Kitchen',
      name: 'Breville Barista Express Espresso Machine',
      description: 'Clean Breville espresso machine with built-in conical burr grinder and 54mm portafilter.',
      specifications: { voltage: '120V', portafilter: '54mm' },
      estimatedValueTier: 3,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['pickup', 'public_meetup'],
      desiredCategories: ['Furniture'],
      desiredSummary: 'Living room couch or mid-century sofa',
      linkedOfferId: null,
    },
    {
      id: 'item_alice_want_couch',
      ownerId: 'user_alice',
      intent: 'want',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Furniture',
      name: 'Living Room Couch',
      description: 'Looking for a clean three-seat living room couch, smoke-free no pets.',
      specifications: {},
      estimatedValueTier: 3,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['pickup', 'public_meetup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: 'item_alice_espresso',
    },
    {
      id: 'item_diego_sofa',
      ownerId: 'user_diego',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Furniture',
      name: 'Mid-Century Emerald Velvet Sofa',
      description: 'Comfortable three-seat velvet sofa in mint condition from smoke-free home.',
      specifications: { width: '82 in', fabric: 'velvet' },
      estimatedValueTier: 3,
      locationId: 'loc_diego_sf',
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      deliveryMethods: ['pickup', 'public_meetup'],
      desiredCategories: ['Kitchen'],
      desiredSummary: 'Breville espresso coffee machine',
      linkedOfferId: null,
    },
    {
      id: 'item_diego_want_espresso',
      ownerId: 'user_diego',
      intent: 'want',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'not_applicable',
      category: 'Kitchen',
      name: 'Espresso Coffee Setup',
      description: 'Want a home espresso coffee maker with steam wand, 120V US plug.',
      specifications: { voltage: '120V' },
      estimatedValueTier: 3,
      locationId: 'loc_diego_sf',
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      deliveryMethods: ['pickup', 'public_meetup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: 'item_diego_sofa',
    },

    // --- Gift item, Negation trap & Mount trap ---
    {
      id: 'item_chloe_gift_foam',
      ownerId: 'user_chloe',
      intent: 'offer_gift',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'good',
      category: 'Music',
      name: 'Acoustic Foam Wedge Tiles (12-Pack Free Gift)',
      description: 'Gift it forward: 12 spare studio acoustic foam wedge tiles for creators.',
      specifications: { count: '12' },
      estimatedValueTier: 1,
      locationId: 'loc_chloe_soma',
      lat: 37.7785,
      lng: -122.4056,
      displayArea: 'SoMa, SF',
      deliveryMethods: ['pickup', 'public_meetup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: null,
    },
    {
      id: 'item_ben_ipad_cracked',
      ownerId: 'user_ben',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'fair',
      category: 'Electronics',
      name: 'iPad Pro 11-inch Tablet (Cracked Screen)',
      description: '256GB iPad Pro tablet, touch works but has a cracked screen corner.',
      specifications: { storage: '256GB' },
      estimatedValueTier: 4,
      locationId: 'loc_ben_oak',
      lat: 37.8342,
      lng: -122.2636,
      displayArea: 'Temescal, Oakland',
      deliveryMethods: ['public_meetup'],
      desiredCategories: ['Music'],
      desiredSummary: 'Guitar or studio monitor speakers',
      linkedOfferId: null,
    },
    {
      id: 'item_diego_nikon_mount',
      ownerId: 'user_diego',
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Photography',
      name: 'Nikon Z-mount 50mm f/1.8 S Lens',
      description: 'Sharp 50mm f/1.8 mirrorless prime lens for Nikon Z-mount cameras.',
      specifications: { mount: 'Nikon Z', focalLength: '50mm' },
      estimatedValueTier: 3,
      locationId: 'loc_diego_sf',
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      deliveryMethods: ['public_meetup'],
      desiredCategories: ['Electronics'],
      desiredSummary: 'iPad Pro tablet with clean screen',
      linkedOfferId: null,
    },
    {
      id: 'item_diego_want_ipad',
      ownerId: 'user_diego',
      intent: 'want',
      itemKind: 'physical',
      flexibility: 'strict',
      condition: 'not_applicable',
      category: 'Electronics',
      name: 'iPad Pro 11-inch Tablet',
      description: 'Looking for an iPad Pro 11-inch tablet for sketching. NO cracked screens, clean screen only.',
      specifications: {},
      estimatedValueTier: 4,
      locationId: 'loc_diego_sf',
      lat: 37.7759,
      lng: -122.4245,
      displayArea: 'Hayes Valley, SF',
      deliveryMethods: ['public_meetup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: null,
    },
    {
      id: 'item_alice_general_studio',
      ownerId: 'user_alice',
      intent: 'offer_trade',
      listingScope: 'general',
      parentItemId: null,
      itemKind: 'physical',
      flexibility: 'any',
      condition: 'good',
      category: 'Photography',
      name: 'Bay Area Photo & Lighting Gear Pool (General)',
      description: 'Umbrella studio kit available for partial swaps—pick an individual softbox, light stand, reflector, or propose a custom portion.',
      specifications: { pool: 'studio-lighting' },
      estimatedValueTier: 4,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Photography', 'Music'],
      desiredSummary: 'Open to partial swaps for studio gear or services',
      linkedOfferId: null,
    },
    {
      id: 'item_alice_sub_softbox',
      ownerId: 'user_alice',
      intent: 'offer_trade',
      listingScope: 'specific',
      parentItemId: 'item_alice_general_studio',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Photography',
      name: 'Aputure Light Dome Mini Softbox',
      description: 'Compact quick-fold Bowens-mount softbox with diffusion cloth and grid, part of the studio lighting pool.',
      specifications: { mount: 'Bowens' },
      estimatedValueTier: 2,
      locationId: 'loc_alice_sf',
      lat: 37.7599,
      lng: -122.4148,
      displayArea: 'Mission District, SF',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: ['Photography', 'Music'],
      desiredSummary: 'Microphone stand or audio cables',
      linkedOfferId: null,
    },
    {
      id: 'item_ben_general_studio_want',
      ownerId: 'user_ben',
      intent: 'want',
      listingScope: 'general',
      parentItemId: null,
      itemKind: 'physical',
      flexibility: 'any',
      condition: 'not_applicable',
      category: 'Photography',
      name: 'Home Studio Lighting & Video Setup (General Want)',
      description: 'Building a small studio corner and open to partial offers for softboxes, stands, LED panels, or tripod mounts.',
      specifications: {},
      estimatedValueTier: 4,
      locationId: 'loc_ben_oak',
      lat: 37.8342,
      lng: -122.2636,
      displayArea: 'Temescal, Oakland',
      deliveryMethods: ['public_meetup', 'pickup'],
      desiredCategories: [],
      desiredSummary: null,
      linkedOfferId: null,
    },
  ];

  const userMetaById = new Map(demoUsers.map((u) => [u.id, u]));
  const preparedItems = seedItems.map((it) => {
    const itemText = buildItemEmbeddingText({
      name: it.name,
      category: it.category,
      description: it.description,
      specifications: it.specifications,
      condition: it.condition,
    });
    const embedding = embedTextDeterministic(itemText);
    const desiredText = [it.desiredSummary ?? '', ...it.desiredCategories].filter(Boolean).join(' ');
    const desiredEmbedding =
      it.intent === 'offer_trade' && desiredText ? embedTextDeterministic(desiredText) : null;
    return { it, embedding, desiredEmbedding };
  });

  await db
    .insert(items)
    .values(
      preparedItems.map(({ it, embedding, desiredEmbedding }) => ({
        id: it.id,
        ownerId: it.ownerId,
        intent: it.intent,
        listingScope: it.listingScope ?? 'specific',
        parentItemId: it.parentItemId ?? null,
        itemKind: it.itemKind,
        flexibility: it.flexibility,
        condition: it.condition,
        status: 'available' as const,
        category: it.category,
        name: it.name,
        description: it.description,
        imageUrls: [],
        specifications: it.specifications,
        estimatedValueTier: it.estimatedValueTier,
        locationId: it.locationId,
        lat: it.lat,
        lng: it.lng,
        displayArea: it.displayArea,
        deliveryMethods: it.deliveryMethods,
        desiredCategories: it.desiredCategories,
        desiredSummary: it.desiredSummary,
        linkedOfferId: it.linkedOfferId,
        embedding,
        desiredEmbedding,
      }))
    )
    .onConflictDoNothing();

  // 6. 2 Projects (1 shared multi-owner, 1 private)
  await db
    .insert(projects)
    .values([
      {
        id: 'proj_studio_build',
        ownerId: 'user_alice',
        name: 'Bay Area Studio Build Collective',
        description: 'Shared swap board for camera lenses, acoustic treatment, and studio wiring.',
        visibility: 'shared',
      },
      {
        id: 'proj_alice_private',
        ownerId: 'user_alice',
        name: 'Home Coffee & Living Room Swap',
        description: 'Private bundle tracking my espresso machine swap for a sofa.',
        visibility: 'private',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(projectMembers)
    .values([
      {
        id: 'pm_studio_alice',
        projectId: 'proj_studio_build',
        userId: 'user_alice',
        role: 'owner',
      },
      {
        id: 'pm_studio_chloe',
        projectId: 'proj_studio_build',
        userId: 'user_chloe',
        role: 'contributor',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(projectItems)
    .values([
      {
        id: 'pi_studio_1',
        projectId: 'proj_studio_build',
        itemId: 'item_alice_lens',
        addedByUserId: 'user_alice',
      },
      {
        id: 'pi_studio_2',
        projectId: 'proj_studio_build',
        itemId: 'item_chloe_panels',
        addedByUserId: 'user_chloe',
      },
      {
        id: 'pi_priv_1',
        projectId: 'proj_alice_private',
        itemId: 'item_alice_espresso',
        addedByUserId: 'user_alice',
      },
      {
        id: 'pi_priv_2',
        projectId: 'proj_alice_private',
        itemId: 'item_alice_want_couch',
        addedByUserId: 'user_alice',
      },
    ])
    .onConflictDoNothing();

  // 7. Materialize match_edges across seeded items in 1 batched SQL insert
  const candidateRecords: CandidateItemRecord[] = preparedItems.map(({ it, embedding, desiredEmbedding }) => {
    const owner = userMetaById.get(it.ownerId);
    return {
      id: it.id,
      ownerId: it.ownerId,
      ownerName: owner?.name ?? 'Trader',
      ownerRatingAvg: owner?.ratingAvg ?? 0,
      ownerTradesCompleted: owner?.tradesCompleted ?? 0,
      ownerPreferences: DEFAULT_USER_PREFERENCES,
      ownerLogistics: DEFAULT_LOGISTICS_PREFERENCES,
      intent: it.intent,
      listingScope: it.listingScope ?? 'specific',
      parentItemId: it.parentItemId ?? null,
      itemKind: it.itemKind,
      flexibility: it.flexibility,
      condition: it.condition,
      status: 'available',
      category: it.category,
      name: it.name,
      description: it.description,
      imageUrls: [],
      specifications: it.specifications,
      estimatedValueTier: it.estimatedValueTier,
      lat: it.lat,
      lng: it.lng,
      displayArea: it.displayArea,
      deliveryMethods: it.deliveryMethods,
      availableFrom: null,
      availableUntil: null,
      fixedDate: null,
      logisticsNotes: null,
      desiredCategories: it.desiredCategories,
      desiredSummary: it.desiredSummary,
      linkedOfferId: it.linkedOfferId,
      embedding,
      desiredEmbedding,
    };
  });

  const recById = new Map(candidateRecords.map((r) => [r.id, r]));
  const seedPairs: ScorePairInput[] = [];
  for (const supplyItem of candidateRecords) {
    if (supplyItem.intent !== 'offer_trade' && supplyItem.intent !== 'offer_gift') continue;
    for (const demandItem of candidateRecords) {
      if (supplyItem.id === demandItem.id || supplyItem.ownerId === demandItem.ownerId) continue;
      if (demandItem.intent !== 'want' && demandItem.flexibility !== 'any') continue;
      const elig = checkStage1Eligibility(supplyItem, demandItem);
      if (!elig.eligible) continue;
      seedPairs.push({ supplyItem, demandItem, distanceKm: elig.distanceKm });
    }
  }

  if (seedPairs.length > 0) {
    const scoredEdges = await detHybridRrfStrategy.scoreBatch({ pairs: seedPairs });
    await db
      .insert(matchEdges)
      .values(
        scoredEdges.map((edge) => ({
          fromItemId: edge.fromItemId,
          toItemId: edge.toItemId,
          fromUserId: recById.get(edge.fromItemId)!.ownerId,
          toUserId: recById.get(edge.toItemId)!.ownerId,
          strategyId: detHybridRrfStrategy.id,
          strategyVersion: detHybridRrfStrategy.version,
          pFulfill: edge.signals.p_fulfill,
          pLogistics: edge.signals.p_logistics,
          pFairness: edge.signals.p_fairness,
          pSynergy: edge.signals.p_synergy,
          rawFeatures: edge.signals.rawFeatures ?? null,
          calibratedScore: edge.signals.calibrated_score,
          dealbreakers: edge.signals.dealbreakers,
          bundleAdjustment: edge.signals.bundleAdjustment ?? null,
          rationale: edge.signals.rationale ?? null,
          updatedAt: now,
        }))
      )
      .onConflictDoNothing();
  }

  // 8. 1 Active Pending Trade Offer with Chat Thread & Messages
  const expiresAt = new Date(Date.now() + 72 * 3600 * 1000);
  await db
    .insert(tradeOffers)
    .values({
      id: 'trade_seed_1',
      initiatorUserId: 'user_alice',
      title: 'Breville Espresso Machine ↔ Emerald Velvet Sofa',
      notes: 'Happy to meet near Dolores Park or arrange pickup in Hayes Valley.',
      status: 'pending',
      cycleDepth: 2,
      expiresAt,
    })
    .onConflictDoNothing();

  await db
    .insert(tradeLegs)
    .values([
      {
        id: 'tleg_seed_1a',
        tradeOfferId: 'trade_seed_1',
        fromUserId: 'user_alice',
        toUserId: 'user_diego',
        itemId: 'item_alice_espresso',
        wantItemId: 'item_diego_want_espresso',
      },
      {
        id: 'tleg_seed_1b',
        tradeOfferId: 'trade_seed_1',
        fromUserId: 'user_diego',
        toUserId: 'user_alice',
        itemId: 'item_diego_sofa',
        wantItemId: 'item_alice_want_couch',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(tradeParticipants)
    .values([
      {
        id: 'tp_seed_1a',
        tradeOfferId: 'trade_seed_1',
        userId: 'user_alice',
        acceptedAt: now,
        completedAt: null,
        rejectedAt: null,
      },
      {
        id: 'tp_seed_1b',
        tradeOfferId: 'trade_seed_1',
        userId: 'user_diego',
        acceptedAt: null,
        completedAt: null,
        rejectedAt: null,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(chatThreads)
    .values({
      id: 'ct_seed_1',
      tradeOfferId: 'trade_seed_1',
      lastMessageAt: now,
      summaryJson: { topic: 'Direct 2-way swap coordination' },
    })
    .onConflictDoNothing();

  await db
    .insert(chatMessages)
    .values([
      {
        id: 'cm_seed_1',
        tradeOfferId: 'trade_seed_1',
        senderUserId: null,
        senderKind: 'ai_negotiator',
        body: 'Trade room initialized: both items are Tier 3 with compatible Mission/Hayes Valley logistics. Items remain available until Diego also accepts.',
        metadataJson: { source: 'seed' },
      },
      {
        id: 'cm_seed_2',
        tradeOfferId: 'trade_seed_1',
        senderUserId: 'user_alice',
        senderKind: 'user',
        body: 'Hey Diego! The Breville has been descaled this week and includes the 54mm portafilter and tamper.',
        metadataJson: null,
      },
    ])
    .onConflictDoNothing();

  // Starter collaborative design, test, and decentralized network entries
  await db
    .insert(collabEntries)
    .values([
      {
        id: 'collab_seed_design_1',
        authorUserId: 'user_alice',
        kind: 'design',
        title: 'Cross-node 3-way barter cycle handoff protocol',
        summary:
          'Allow participants across federated BarterVerse nodes to co-sign a 3-way cycle without exposing private email addresses or central custody.',
        externalUrl: null,
        payloadJson: { specSection: 'docs/DECENTRALIZED_NETWORK.md#cycles' },
        status: 'exploring',
        votesCount: 2,
      },
      {
        id: 'collab_seed_test_1',
        authorUserId: 'user_ben',
        kind: 'test',
        title: 'Digital service vs local physical return-want distance guard',
        summary:
          'Remote digital tutoring offers should bypass distance penalties, while still honoring pickup distance when paired with a local physical return-want.',
        externalUrl: null,
        payloadJson: {
          queryTitle: 'TypeScript & WebGPU Architecture Review (Digital)',
          candidateTitle: 'Makita 18V Brushless Hammer Drill (Local Pickup)',
          expectedOutcome: 'should_match',
        },
        status: 'open',
        votesCount: 1,
      },
      {
        id: 'collab_seed_network_1',
        authorUserId: 'user_admin',
        kind: 'network',
        title: 'Signed portable item envelopes (WebCrypto Ed25519)',
        summary:
          'Sign /api/network/feed item envelopes with each node keypair so peers can verify authenticity offline before indexing listings.',
        externalUrl: null,
        payloadJson: { targetProtocol: 'barterverse/0.2' },
        status: 'open',
        votesCount: 2,
      },
      {
        id: 'collab_seed_growth_1',
        authorUserId: 'user_chloe',
        kind: 'growth',
        title: 'Shareable invite links for 2-of-3 swap chains',
        summary:
          'Let traders share an open 3-way trade chain in local or hobby groups so someone with the missing item can join and complete the swap.',
        externalUrl: null,
        payloadJson: { loop: '3_way_cycle_recruitment' },
        status: 'open',
        votesCount: 2,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(collabVotes)
    .values([
      { id: 'cv_seed_1', entryId: 'collab_seed_design_1', userId: 'user_alice' },
      { id: 'cv_seed_2', entryId: 'collab_seed_design_1', userId: 'user_ben' },
      { id: 'cv_seed_3', entryId: 'collab_seed_test_1', userId: 'user_ben' },
      { id: 'cv_seed_4', entryId: 'collab_seed_network_1', userId: 'user_admin' },
      { id: 'cv_seed_5', entryId: 'collab_seed_network_1', userId: 'user_alice' },
      { id: 'cv_seed_6', entryId: 'collab_seed_growth_1', userId: 'user_chloe' },
      { id: 'cv_seed_7', entryId: 'collab_seed_growth_1', userId: 'user_alice' },
    ])
    .onConflictDoNothing();

  await db
    .insert(collabRoleClaims)
    .values([
      {
        id: 'crc_seed_1',
        roleKey: 'pool_captain',
        userId: 'user_alice',
        focusArea: 'Bay Area Camera & Studio Pool',
        commitmentNote:
          'Organizing lens, lighting, and studio listings with clear return-wants.',
        projectId: 'proj_studio_build',
        status: 'active',
      },
      {
        id: 'crc_seed_2',
        roleKey: 'cycle_scout',
        userId: 'user_ben',
        focusArea: 'East Bay Tools & Maker Swaps',
        commitmentNote:
          'Helping connect local tool and audio trades that need a third participant.',
        projectId: null,
        status: 'active',
      },
    ])
    .onConflictDoNothing();

  return {
    seeded: true,
    users: demoUsers.length,
    items: seedItems.length,
    fixtures: GOLDEN_FIXTURES.length,
  };
}
