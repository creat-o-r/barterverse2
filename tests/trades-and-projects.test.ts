import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { createLocalTestEnvironment } from '../src/adapters/local';
import {
  canAddProjectItem,
  canRemoveProjectItem,
  createItemWithReturnWants,
  deleteProjectWithGuard,
} from '../src/core/domain/guards';
import {
  acceptTrade,
  confirmTradeCompletion,
  proposeTrade,
  submitTradeRating,
} from '../src/core/domain/trades';
import { items, projectItems, projects, tradeOffers, user } from '../src/db/schema';

describe('Linked Return-Wants, Collaborative Projects, & Atomic N-Party Trades', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
  });

  afterAll(async () => {
    await env.close();
  });

  it('auto-spawns linked return-want items when creating an offer_trade', async () => {
    const res = await createItemWithReturnWants(env.ports, 'user_alice', {
      intent: 'offer_trade',
      itemKind: 'physical',
      flexibility: 'category',
      condition: 'like_new',
      category: 'Music',
      name: 'Fender Telecaster Electric Guitar',
      description: 'Mexican Telecaster in butterscotch blonde with gig bag.',
      imageUrls: [],
      specifications: { pickups: 'Single-coil' },
      estimatedValueTier: 4,
      deliveryMethods: ['public_meetup'],
      desiredCategories: ['Photography'],
      desiredSummary: 'Fujifilm X100V camera',
      returnWants: [
        {
          name: 'Fujifilm X100V Compact Camera',
          category: 'Photography',
          description: 'Clean shutter count preferred',
          flexibility: 'strict',
        },
      ],
    });

    expect(res.item.intent).toBe('offer_trade');
    expect(res.spawnedWants).toHaveLength(1);
    expect(res.spawnedWants[0].intent).toBe('want');
    expect(res.spawnedWants[0].linkedOfferId).toBe(res.item.id);
    expect(res.spawnedWants[0].ownerId).toBe('user_alice');
  });

  it('enforces Collaborative Shared Project permissions and <= 1 unique-owner delete guard', async () => {
    const db = env.ports.db.drizzle;

    const [sharedProj] = await db
      .insert(projects)
      .values({
        id: 'proj_test_shared',
        ownerId: 'user_alice',
        name: 'Shared Gear Pool',
        description: 'Test shared project',
        visibility: 'shared',
      })
      .returning();

    // Owner Alice adds her own item -> uniqueOwners === 1 -> delete still allowed
    const aliceAdd = await canAddProjectItem(db, sharedProj.id, 'user_alice', 'item_alice_espresso');
    expect(aliceAdd.ok).toBe(true);
    await db.insert(projectItems).values({
      projectId: sharedProj.id,
      itemId: 'item_alice_espresso',
      addedByUserId: 'user_alice',
    });

    // Ben tries to add Alice's item -> rejected
    const badAdd = await canAddProjectItem(db, sharedProj.id, 'user_ben', 'item_alice_lens');
    expect(badAdd.ok).toBe(false);

    // Ben adds his own item -> uniqueOwners becomes 2
    const benAdd = await canAddProjectItem(db, sharedProj.id, 'user_ben', 'item_ben_wiring');
    expect(benAdd.ok).toBe(true);
    await db.insert(projectItems).values({
      projectId: sharedProj.id,
      itemId: 'item_ben_wiring',
      addedByUserId: 'user_ben',
    });

    // Alice tries to delete shared project with 2 unique item owners -> blocked (409)
    const blockedDelete = await deleteProjectWithGuard(db, sharedProj.id, 'user_alice');
    expect(blockedDelete.ok).toBe(false);
    expect(blockedDelete.status).toBe(409);

    // Ben removes his own item (allowed) -> uniqueOwners drops back to 1
    const canBenRemove = await canRemoveProjectItem(db, sharedProj.id, 'user_ben', 'item_ben_wiring');
    expect(canBenRemove.ok).toBe(true);
    await db
      .delete(projectItems)
      .where(eq(projectItems.itemId, 'item_ben_wiring'));

    // Now Alice can delete the shared project (uniqueOwners <= 1)
    const okDelete = await deleteProjectWithGuard(db, sharedProj.id, 'user_alice');
    expect(okDelete.ok).toBe(true);
    expect(okDelete.status).toBe(200);
  });

  it('keeps items available during partial 3-way consensus, locks atomically on final accept, auto-cancels rivals, and completes', async () => {
    const db = env.ports.db.drizzle;

    // Propose 3-way cycle: Alice -> Chloe -> Ben -> Alice
    const cycleProp = await proposeTrade(env.ports, 'user_alice', {
      title: '3-Way Studio Cycle',
      notes: 'Mission + SoMa + Oakland swap',
      cycleDepth: 3,
      legs: [
        {
          fromUserId: 'user_alice',
          toUserId: 'user_chloe',
          itemId: 'item_alice_lens',
          wantItemId: 'item_chloe_want_lens',
        },
        {
          fromUserId: 'user_chloe',
          toUserId: 'user_ben',
          itemId: 'item_chloe_panels',
          wantItemId: 'item_ben_want_panels',
        },
        {
          fromUserId: 'user_ben',
          toUserId: 'user_alice',
          itemId: 'item_ben_wiring',
          wantItemId: 'item_alice_want_wiring',
        },
      ],
    });

    expect(cycleProp.ok).toBe(true);
    const cycleId = cycleProp.trade.id as string;

    // Also propose a competing 1:1 trade touching item_alice_lens (must still succeed because items aren't locked yet!)
    const rivalProp = await proposeTrade(env.ports, 'user_diego', {
      title: 'Competing Lens Swap',
      legs: [
        {
          fromUserId: 'user_diego',
          toUserId: 'user_alice',
          itemId: 'item_diego_sofa',
        },
        {
          fromUserId: 'user_alice',
          toUserId: 'user_diego',
          itemId: 'item_alice_lens',
        },
      ],
    });
    expect(rivalProp.ok).toBe(true);
    const rivalId = rivalProp.trade.id as string;

    // Ben accepts (2 of 3 accepted) -> items MUST still remain 'available'
    const benAccept = await acceptTrade(env.ports, cycleId, 'user_ben');
    expect(benAccept.ok).toBe(true);
    expect(benAccept.tradeStatus).toBe('pending');
    expect(benAccept.acceptedCount).toBe(2);
    expect(benAccept.totalParticipants).toBe(3);

    const midItems = await db
      .select({ id: items.id, status: items.status })
      .from(items)
      .where(inArray(items.id, ['item_alice_lens', 'item_chloe_panels', 'item_ben_wiring']));
    expect(midItems.every((i) => i.status === 'available')).toBe(true);

    // Chloe accepts (3 of 3) -> atomic lock to 'pending', trade -> 'accepted', rival -> 'cancelled'
    const chloeAccept = await acceptTrade(env.ports, cycleId, 'user_chloe');
    expect(chloeAccept.ok).toBe(true);
    expect(chloeAccept.tradeStatus).toBe('accepted');
    expect(chloeAccept.acceptedCount).toBe(3);

    const lockedItems = await db
      .select({ id: items.id, status: items.status })
      .from(items)
      .where(inArray(items.id, ['item_alice_lens', 'item_chloe_panels', 'item_ben_wiring']));
    expect(lockedItems.every((i) => i.status === 'pending')).toBe(true);

    const [rivalAfter] = await db
      .select({ status: tradeOffers.status })
      .from(tradeOffers)
      .where(eq(tradeOffers.id, rivalId));
    expect(rivalAfter.status).toBe('cancelled');

    // Completion requires all 3 participants
    const [aliceBefore] = await db
      .select({ tradesCompleted: user.tradesCompleted })
      .from(user)
      .where(eq(user.id, 'user_alice'));

    const c1 = await confirmTradeCompletion(env.ports, cycleId, 'user_alice');
    expect(c1.tradeStatus).toBe('accepted');
    const c2 = await confirmTradeCompletion(env.ports, cycleId, 'user_ben');
    expect(c2.tradeStatus).toBe('accepted');
    const c3 = await confirmTradeCompletion(env.ports, cycleId, 'user_chloe');
    expect(c3.tradeStatus).toBe('completed');

    const tradedItems = await db
      .select({ status: items.status })
      .from(items)
      .where(inArray(items.id, ['item_alice_lens', 'item_chloe_panels', 'item_ben_wiring']));
    expect(tradedItems.every((i) => i.status === 'traded')).toBe(true);

    const [aliceAfter] = await db
      .select({ tradesCompleted: user.tradesCompleted })
      .from(user)
      .where(eq(user.id, 'user_alice'));
    expect(aliceAfter.tradesCompleted).toBe(aliceBefore.tradesCompleted + 1);

    // Post-completion rating updates ratee's ratingAvg
    const rateRes = await submitTradeRating(env.ports, cycleId, 'user_alice', {
      rateeUserId: 'user_chloe',
      overall: 5,
      responsiveness: 5,
      accuracy: 5,
      communication: 5,
      comment: 'Smooth handoff!',
    });
    expect(rateRes.ok).toBe(true);
  });

  it('serves project summary stats, enforces PATCH visibility protection on multi-owner pools, and supports project lifecycle via HTTP', async () => {
    const signInRes = await env.app.fetch(
      new Request('http://localhost/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'alice@barter.local', password: 'barter1234' }),
      })
    );
    expect(signInRes.status).toBe(200);
    const cookie = (signInRes.headers.get('set-cookie') ?? '').split(';')[0];

    const listRes = await env.app.fetch(
      new Request('http://localhost/api/projects', { headers: { cookie } })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      projects: Array<{
        id: string;
        offerCount?: number;
        wantCount?: number;
        giftCount?: number;
        previewImageUrls?: string[];
        contributedByMe?: boolean;
      }>;
    };
    const studio = listJson.projects.find((p) => p.id === 'proj_studio_build');
    expect(studio).toBeDefined();
    expect(typeof studio?.offerCount).toBe('number');
    expect(typeof studio?.wantCount).toBe('number');
    expect(typeof studio?.giftCount).toBe('number');
    expect(Array.isArray(studio?.previewImageUrls)).toBe(true);
    expect(studio?.contributedByMe).toBe(true);

    // Multi-owner shared project cannot be switched to private (409)
    const blockPrivateRes = await env.app.fetch(
      new Request('http://localhost/api/projects/proj_studio_build', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ visibility: 'private' }),
      })
    );
    expect(blockPrivateRes.status).toBe(409);

    // Name/description edits on multi-owner shared project still succeed (200)
    const okPatchRes = await env.app.fetch(
      new Request('http://localhost/api/projects/proj_studio_build', {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          description: 'Updated shared swap board description.',
        }),
      })
    );
    expect(okPatchRes.status).toBe(200);

    // Create -> Edit -> Delete single-owner project lifecycle
    const createRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'HTTP Lifecycle Pool',
          description: 'Initial notes',
          visibility: 'shared',
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { project: { id: string } }).project;

    const editRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${created.id}`, {
        method: 'PATCH',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'HTTP Lifecycle Pool Renamed',
          visibility: 'private',
        }),
      })
    );
    expect(editRes.status).toBe(200);
    const edited = ((await editRes.json()) as { project: { name: string; visibility: string } }).project;
    expect(edited.name).toBe('HTTP Lifecycle Pool Renamed');
    expect(edited.visibility).toBe('private');

    const delRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${created.id}`, {
        method: 'DELETE',
        headers: { cookie },
      })
    );
    expect(delRes.status).toBe(200);
  });
});
