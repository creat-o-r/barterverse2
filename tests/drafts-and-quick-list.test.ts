import { eq, or } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { drainPendingJobs } from '../src/core/jobs';
import { items, matchEdges } from '../src/db/schema';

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

describe('Persistent Drafts & Quick-List Draft Flow', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;
  let aliceCookie: string;
  let bobCookie: string;
  let aliceId: string;
  let bobId: string;

  beforeAll(async () => {
    env = await createLocalTestEnvironment({ dataDir: ':memory:', autoSeed: true });
    aliceCookie = await signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234');
    bobCookie = await signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234');

    const meAlice = (await (
      await env.app.fetch(new Request('http://localhost/api/me', { headers: { cookie: aliceCookie } }))
    ).json()) as { user: { id: string } };
    const meBob = (await (
      await env.app.fetch(new Request('http://localhost/api/me', { headers: { cookie: bobCookie } }))
    ).json()) as { user: { id: string } };
    aliceId = meAlice.user.id;
    bobId = meBob.user.id;
  });

  afterAll(async () => {
    await env.close();
  });

  it('creates a minimal draft with draft children, enforces privacy across catalog/detail/OG/matches/trades/projects', async () => {
    // 1. Create a general draft with empty description, sub-listing, and return-want
    const createRes = await env.app.fetch(
      new Request('http://localhost/api/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          intent: 'offer_trade',
          listingScope: 'general',
          status: 'draft',
          itemKind: 'physical',
          flexibility: 'any',
          condition: 'good',
          category: 'Electronics',
          name: 'Secret Draft Studio Bundle',
          description: '',
          deliveryMethods: ['public_meetup'],
          returnWants: [{ name: 'Draft Return Want Mic', category: 'Audio & Music' }],
          subListings: [{ name: 'Draft Sub Light Stand', category: 'Electronics' }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      item: { id: string; status: string; name: string };
      createdReturnWants: Array<{ id: string; status: string }>;
      createdSubListings: Array<{ id: string; status: string }>;
    };
    expect(created.item.status).toBe('draft');
    expect(created.createdReturnWants[0].status).toBe('draft');
    expect(created.createdSubListings[0].status).toBe('draft');

    const draftId = created.item.id;
    const subId = created.createdSubListings[0].id;
    const wantId = created.createdReturnWants[0].id;

    // Verify no match edges created for draft
    const edges = await env.ports.db.drizzle
      .select()
      .from(matchEdges)
      .where(or(eq(matchEdges.fromItemId, draftId), eq(matchEdges.toItemId, draftId)));
    expect(edges).toHaveLength(0);

    // 2. Hidden from public GET /api/items
    const publicList = (await (
      await env.app.fetch(new Request('http://localhost/api/items?q=Secret+Draft+Studio+Bundle'))
    ).json()) as { items: Array<{ id: string }> };
    expect(publicList.items.some((i) => i.id === draftId)).toBe(false);

    // 3. Draft list privacy: 401 unauth, 403 cross-user, 200 owner-only
    const unauthDrafts = await env.app.fetch(new Request('http://localhost/api/items?status=draft'));
    expect(unauthDrafts.status).toBe(401);

    const bobViewingAliceDrafts = await env.app.fetch(
      new Request(`http://localhost/api/items?ownerId=${aliceId}&status=draft`, {
        headers: { cookie: bobCookie },
      })
    );
    expect(bobViewingAliceDrafts.status).toBe(403);

    const aliceDrafts = (await (
      await env.app.fetch(
        new Request('http://localhost/api/items?status=draft', {
          headers: { cookie: aliceCookie },
        })
      )
    ).json()) as { items: Array<{ id: string; ownerId: string }> };
    expect(aliceDrafts.items.some((i) => i.id === draftId)).toBe(true);
    expect(aliceDrafts.items.every((i) => i.ownerId === aliceId)).toBe(true);

    // 4. GET /api/items/:id -> 404 for non-owner, 200 for owner
    const bobGet = await env.app.fetch(
      new Request(`http://localhost/api/items/${draftId}`, { headers: { cookie: bobCookie } })
    );
    expect(bobGet.status).toBe(404);

    const aliceGet = await env.app.fetch(
      new Request(`http://localhost/api/items/${draftId}`, { headers: { cookie: aliceCookie } })
    );
    expect(aliceGet.status).toBe(200);

    // 5. GET /items/:id OG HTML -> 404 without leaking draft title
    const ogRes = await env.app.fetch(
      new Request(`http://localhost/items/${draftId}`, { headers: { accept: 'text/html' } })
    );
    expect(ogRes.status).toBe(404);
    expect(await ogRes.text()).not.toContain('Secret Draft Studio Bundle');

    // 6. Matching endpoint -> 404 for non-owner, 400 for owner
    const bobMatch = await env.app.fetch(
      new Request(`http://localhost/api/matches/${draftId}`, { headers: { cookie: bobCookie } })
    );
    expect(bobMatch.status).toBe(404);

    const aliceMatch = await env.app.fetch(
      new Request(`http://localhost/api/matches/${draftId}`, { headers: { cookie: aliceCookie } })
    );
    expect(aliceMatch.status).toBe(400);

    // 7. Reject draft in shared project, allow in private project
    const sharedProjRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ name: 'Shared Pool', visibility: 'shared' }),
      })
    );
    const sharedProj = ((await sharedProjRes.json()) as { project: { id: string } }).project;
    const addShared = await env.app.fetch(
      new Request(`http://localhost/api/projects/${sharedProj.id}/items`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ itemId: draftId }),
      })
    );
    expect(addShared.status).toBe(403);

    const privateProjRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ name: 'Private Drafts', visibility: 'private' }),
      })
    );
    const privateProj = ((await privateProjRes.json()) as { project: { id: string } }).project;
    const addPrivate = await env.app.fetch(
      new Request(`http://localhost/api/projects/${privateProj.id}/items`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ itemId: draftId }),
      })
    );
    expect(addPrivate.status).toBe(201);

    // 8. Reject draft in trade proposal
    const bobItems = (await (
      await env.app.fetch(new Request(`http://localhost/api/items?ownerId=${bobId}&status=available`))
    ).json()) as { items: Array<{ id: string }> };
    const bobItemId = bobItems.items[0].id;
    const tradeRes = await env.app.fetch(
      new Request('http://localhost/api/trades', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: bobCookie },
        body: JSON.stringify({
          title: 'Try trading a draft',
          legs: [
            { fromUserId: bobId, toUserId: aliceId, itemId: bobItemId },
            { fromUserId: aliceId, toUserId: bobId, itemId: draftId },
          ],
        }),
      })
    );
    expect(tradeRes.status).toBeGreaterThanOrEqual(400);

    // 9. Publishing incomplete draft fails with 400
    const badPublish = await env.app.fetch(
      new Request(`http://localhost/api/items/${draftId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ status: 'available' }),
      })
    );
    expect(badPublish.status).toBe(400);

    // 10. Publishing with valid description cascades 'available' to sub-listing & return-want
    const goodPublish = await env.app.fetch(
      new Request(`http://localhost/api/items/${draftId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          status: 'available',
          description: 'Ready studio bundle with stand and accessories.',
        }),
      })
    );
    expect(goodPublish.status).toBe(200);
    await drainPendingJobs(env.ports, 20);

    const [subRow] = await env.ports.db.drizzle.select().from(items).where(eq(items.id, subId));
    const [wantRow] = await env.ports.db.drizzle.select().from(items).where(eq(items.id, wantId));
    expect(subRow.status).toBe('available');
    expect(wantRow.status).toBe('available');

    const nowPublic = (await (
      await env.app.fetch(new Request('http://localhost/api/items?q=Secret+Draft+Studio+Bundle'))
    ).json()) as { items: Array<{ id: string }> };
    expect(nowPublic.items.some((i) => i.id === draftId)).toBe(true);

    // 11. Unpublishing back to draft removes matchEdges and hides from public catalog
    const unpublishRes = await env.app.fetch(
      new Request(`http://localhost/api/items/${draftId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ status: 'draft' }),
      })
    );
    expect(unpublishRes.status).toBe(200);

    const edgesAfter = await env.ports.db.drizzle
      .select()
      .from(matchEdges)
      .where(or(eq(matchEdges.fromItemId, draftId), eq(matchEdges.toItemId, draftId)));
    expect(edgesAfter).toHaveLength(0);

    const [wantAfter] = await env.ports.db.drizzle.select().from(items).where(eq(items.id, wantId));
    expect(wantAfter.status).toBe('draft');

    const hiddenAgain = (await (
      await env.app.fetch(new Request('http://localhost/api/items?q=Secret+Draft+Studio+Bundle'))
    ).json()) as { items: Array<{ id: string }> };
    expect(hiddenAgain.items.some((i) => i.id === draftId)).toBe(false);
  });

  it('supports Quick-List save as draft, shared-project guard, in-place draft update, and publish cascade', async () => {
    // Shared project rejected with publishMode: 'draft'
    const sharedFail = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          publishMode: 'draft',
          saveAsProject: true,
          projectName: 'Should Fail Shared Draft',
          projectVisibility: 'shared',
          items: [
            {
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'good',
              category: 'Electronics',
              name: 'Quick Draft Keyboard',
              description: '',
              deliveryMethods: ['public_meetup'],
              returnWants: [],
            },
          ],
        }),
      })
    );
    expect(sharedFail.status).toBe(400);

    // Private project allowed with publishMode: 'draft'
    const saveDraftRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          publishMode: 'draft',
          saveAsProject: true,
          projectName: 'Private Quick Draft Pack',
          projectVisibility: 'private',
          items: [
            {
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'like_new',
              category: 'Electronics',
              name: 'Quick Draft Keyboard',
              description: '',
              deliveryMethods: ['public_meetup'],
              returnWants: [{ name: 'Quick Draft Headphones', category: 'Music & Audio' }],
            },
          ],
        }),
      })
    );
    expect(saveDraftRes.status).toBe(201);
    const saved = (await saveDraftRes.json()) as {
      savedStatus: string;
      createdItems: Array<{ id: string; status: string; name: string }>;
      project: { id: string; visibility: string };
    };
    expect(saved.savedStatus).toBe('draft');
    expect(saved.createdItems[0].status).toBe('draft');
    expect(saved.project.visibility).toBe('private');

    const draftId = saved.createdItems[0].id;
    const spawnedWantsBefore = await env.ports.db.drizzle
      .select()
      .from(items)
      .where(eq(items.linkedOfferId, draftId));
    expect(spawnedWantsBefore).toHaveLength(1);
    expect(spawnedWantsBefore[0].status).toBe('draft');

    // Update existing draft in-place while keeping it a draft
    const updateDraftRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          publishMode: 'draft',
          items: [
            {
              existingItemId: draftId,
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'new',
              category: 'Electronics',
              name: 'Quick Draft Keyboard Pro',
              description: 'Mechanical keyboard with tactile switches and cable.',
              deliveryMethods: ['public_meetup', 'ship'],
              returnWants: [{ name: 'Quick Draft Headphones', category: 'Music & Audio' }],
            },
          ],
        }),
      })
    );
    expect(updateDraftRes.status).toBe(200);
    const updatedDraft = (await updateDraftRes.json()) as {
      savedStatus: string;
      updatedItems: Array<{ id: string; status: string; name: string }>;
    };
    expect(updatedDraft.savedStatus).toBe('draft');
    expect(updatedDraft.updatedItems[0].status).toBe('draft');
    expect(updatedDraft.updatedItems[0].name).toBe('Quick Draft Keyboard Pro');

    // Publish existing draft via Quick-List commit
    const publishRes = await env.app.fetch(
      new Request('http://localhost/api/quick-list/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          publishMode: 'publish',
          items: [
            {
              existingItemId: draftId,
              intent: 'offer_trade',
              itemKind: 'physical',
              flexibility: 'category',
              condition: 'new',
              category: 'Electronics',
              name: 'Quick Draft Keyboard Pro',
              description: 'Mechanical keyboard with tactile switches and cable.',
              deliveryMethods: ['public_meetup', 'ship'],
              returnWants: [{ name: 'Quick Draft Headphones', category: 'Music & Audio' }],
            },
          ],
        }),
      })
    );
    expect(publishRes.status).toBe(200);
    const published = (await publishRes.json()) as {
      savedStatus: string;
      updatedItems: Array<{ id: string; status: string }>;
    };
    expect(published.savedStatus).toBe('available');
    expect(published.updatedItems[0].status).toBe('available');

    const spawnedWantsAfter = await env.ports.db.drizzle
      .select()
      .from(items)
      .where(eq(items.linkedOfferId, draftId));
    expect(spawnedWantsAfter[0].status).toBe('available');
  });
});
