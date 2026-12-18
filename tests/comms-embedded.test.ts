import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalTestEnvironment } from '../src/adapters/local';
import { dispatchProjectBridgeEvent } from '../src/core/comms/bridges';
import { sendFederatedMessage } from '../src/core/comms/federated-inbox';
import {
  ensureNodeSigningIdentity,
  signFederatedMessage,
} from '../src/core/network/crypto';
import { BARTERVERSE_PROTOCOL_VERSION } from '../src/core/network/protocol';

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

describe('Embedded Social Communications (Options 1, 2, 3, 4, 6)', () => {
  let env: Awaited<ReturnType<typeof createLocalTestEnvironment>>;
  let aliceCookie = '';
  let benCookie = '';
  let chloeCookie = '';
  let diegoCookie = '';

  beforeAll(async () => {
    env = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      allowLocalPeers: true,
    });
    [aliceCookie, benCookie, chloeCookie, diegoCookie] = await Promise.all([
      signInAndGetCookie(env.app, 'alice@barter.local', 'barter1234'),
      signInAndGetCookie(env.app, 'ben@barter.local', 'barter1234'),
      signInAndGetCookie(env.app, 'chloe@barter.local', 'barter1234'),
      signInAndGetCookie(env.app, 'diego@barter.local', 'barter1234'),
    ]);
  });

  afterAll(async () => {
    await env.close();
  });

  it('supports polymorphic item Q&A, private vs shared project lounges, collab discussion, and block guards', async () => {
    // 1. Item Q&A room
    const itemsRes = await env.app.fetch(new Request('http://localhost/api/items?limit=10'));
    const itemsJson = (await itemsRes.json()) as {
      items: Array<{ id: string; ownerId: string; name: string }>;
    };
    const benItem = itemsJson.items.find((i) => i.ownerId === 'user_ben');
    expect(benItem).toBeDefined();

    const qaPost = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/item/${benItem!.id}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ body: 'Does this include original accessories?' }),
      })
    );
    expect(qaPost.status).toBe(201);

    const qaGet = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/item/${benItem!.id}`, {
        headers: { cookie: benCookie },
      })
    );
    expect(qaGet.status).toBe(200);
    const qaBody = (await qaGet.json()) as {
      messages: Array<{ body: string; senderName: string }>;
    };
    expect(qaBody.messages.some((m) => m.body.includes('original accessories'))).toBe(true);

    // 2. Private vs shared project lounges
    const privProjRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: 'Private Planning Vault',
          description: 'Just me',
          visibility: 'private',
        }),
      })
    );
    expect(privProjRes.status).toBe(201);
    const privProj = ((await privProjRes.json()) as { project: { id: string } }).project;

    const nonMemberRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/project/${privProj.id}`, {
        headers: { cookie: chloeCookie },
      })
    );
    expect(nonMemberRes.status).toBe(403);

    const sharedProjRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: 'Audio Gear Swap Pool',
          description: 'Community mics & monitors',
          visibility: 'shared',
        }),
      })
    );
    expect(sharedProjRes.status).toBe(201);
    const sharedProj = ((await sharedProjRes.json()) as { project: { id: string } }).project;

    const chloeJoinLounge = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/project/${sharedProj.id}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: chloeCookie },
        body: JSON.stringify({ body: 'Hello Audio Pool!' }),
      })
    );
    expect(chloeJoinLounge.status).toBe(201);

    // 3. Open Lab collab discussion
    const collabRes = await env.app.fetch(new Request('http://localhost/api/collab/entries'));
    const collabJson = (await collabRes.json()) as { entries: Array<{ id: string }> };
    if (collabJson.entries.length > 0) {
      const discussRes = await env.app.fetch(
        new Request(
          `http://localhost/api/comms/rooms/collab/${collabJson.entries[0]!.id}/messages`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', cookie: aliceCookie },
            body: JSON.stringify({ body: 'Love this RFC direction!' }),
          }
        )
      );
      expect(discussRes.status).toBe(201);
    }

    // 4. DM & bidirectional block enforcement
    const dmRes = await env.app.fetch(
      new Request('http://localhost/api/comms/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          targetUserId: 'user_diego',
          initialMessage: 'Hey Diego, still open to swap?',
        }),
      })
    );
    expect(dmRes.status).toBe(200);
    const dmRoom = ((await dmRes.json()) as { room: { entityId: string } }).room;

    // Diego blocks Alice -> DM room access must return 403
    const blockRes = await env.app.fetch(
      new Request('http://localhost/api/me/blocks', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: diegoCookie },
        body: JSON.stringify({ blockedUserId: 'user_alice', reason: 'Test block' }),
      })
    );
    expect(blockRes.status).toBe(201);

    const blockedDmRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmRoom.entityId}`, {
        headers: { cookie: aliceCookie },
      })
    );
    expect(blockedDmRes.status).toBe(403);

    // Clean up block
    await env.app.fetch(
      new Request('http://localhost/api/me/blocks/user_alice', {
        method: 'DELETE',
        headers: { cookie: diegoCookie },
      })
    );
  });

  it('tracks unread counts in unified inbox and clears them on read', async () => {
    const dmRes = await env.app.fetch(
      new Request('http://localhost/api/comms/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          targetUserId: 'user_ben',
          initialMessage: 'Ping Ben for unified inbox check',
        }),
      })
    );
    expect(dmRes.status).toBe(200);
    const dmEntityId = ((await dmRes.json()) as { room: { entityId: string } }).room.entityId;

    const benInboxBefore = await env.app.fetch(
      new Request('http://localhost/api/comms/inbox', {
        headers: { cookie: benCookie },
      })
    );
    expect(benInboxBefore.status).toBe(200);
    const beforeData = (await benInboxBefore.json()) as {
      totalUnread: number;
      rooms: Array<{ roomKey: string; unreadCount: number }>;
    };
    const dmEntryBefore = beforeData.rooms.find((r) => r.roomKey === `dm:${dmEntityId}`);
    expect(dmEntryBefore).toBeDefined();
    expect(dmEntryBefore!.unreadCount).toBeGreaterThanOrEqual(1);

    const markReadRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmEntityId}/read`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({}),
      })
    );
    expect(markReadRes.status).toBe(200);

    const benInboxAfter = await env.app.fetch(
      new Request('http://localhost/api/comms/inbox', {
        headers: { cookie: benCookie },
      })
    );
    const afterData = (await benInboxAfter.json()) as {
      rooms: Array<{ roomKey: string; unreadCount: number }>;
    };
    const dmEntryAfter = afterData.rooms.find((r) => r.roomKey === `dm:${dmEntityId}`);
    expect(dmEntryAfter?.unreadCount).toBe(0);
  });

  it('executes interactive action cards: meetup_proposal, counter_offer -> trade_offers, missing_hop_card, and inline quick-list', async () => {
    // 1. Meetup proposal card
    const dmRes = await env.app.fetch(
      new Request('http://localhost/api/comms/dm', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ targetUserId: 'user_ben' }),
      })
    );
    const dmEntityId = ((await dmRes.json()) as { room: { entityId: string } }).room.entityId;

    const meetupPost = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmEntityId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          card: {
            cardType: 'meetup_proposal',
            locationLabel: 'Mission Dolores Park',
            deliveryMethod: 'public_meetup',
            proposedTimeIso: new Date(Date.now() + 86_400_000).toISOString(),
            notes: 'Near the tennis courts',
          },
        }),
      })
    );
    expect(meetupPost.status).toBe(201);
    const meetupMsg = ((await meetupPost.json()) as { message: { id: string } }).message;

    const confirmRes = await env.app.fetch(
      new Request(
        `http://localhost/api/comms/rooms/dm/${dmEntityId}/cards/${meetupMsg.id}/action`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: benCookie },
          body: JSON.stringify({ action: 'confirm' }),
        }
      )
    );
    expect(confirmRes.status).toBe(200);
    const confirmedData = (await confirmRes.json()) as {
      message: { metadataJson: { status: string; confirmedByUserIds: string[] } };
    };
    expect(confirmedData.message.metadataJson.status).toBe('confirmed');
    expect(confirmedData.message.metadataJson.confirmedByUserIds).toContain('user_ben');

    // 2. Inline Quick-List in room + Counter-Offer -> creates real trade_offer
    const aliceQlRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmEntityId}/quick-list`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ text: 'Offering portable LED video light in good condition' }),
      })
    );
    expect(aliceQlRes.status).toBe(201);
    const aliceQlData = (await aliceQlRes.json()) as {
      message: { cardType: string };
      createdItems: Array<{ id: string }>;
    };
    expect(aliceQlData.message.cardType).toBe('quick_list_card');
    const aliceCreatedItemId = aliceQlData.createdItems[0]!.id;

    const benQlRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmEntityId}/quick-list`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({ text: 'Offering studio XLR cable bundle like new' }),
      })
    );
    expect(benQlRes.status).toBe(201);
    const benCreatedItemId = (
      (await benQlRes.json()) as { createdItems: Array<{ id: string }> }
    ).createdItems[0]!.id;

    const counterRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/dm/${dmEntityId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          card: {
            cardType: 'counter_offer',
            title: 'LED Light ↔ XLR Bundle',
            offeredItemId: aliceCreatedItemId,
            requestedItemId: benCreatedItemId,
            targetUserId: 'user_ben',
            note: 'Straight swap!',
          },
        }),
      })
    );
    expect(counterRes.status).toBe(201);
    const counterMsgId = ((await counterRes.json()) as { message: { id: string } }).message.id;

    const acceptCounterRes = await env.app.fetch(
      new Request(
        `http://localhost/api/comms/rooms/dm/${dmEntityId}/cards/${counterMsgId}/action`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: benCookie },
          body: JSON.stringify({ action: 'accept' }),
        }
      )
    );
    expect(acceptCounterRes.status).toBe(200);
    const acceptJson = (await acceptCounterRes.json()) as {
      tradeOfferId?: string;
      message: { metadataJson: { status: string; resultingTradeOfferId: string } };
    };
    expect(acceptJson.tradeOfferId).toBeTruthy();
    expect(acceptJson.message.metadataJson.status).toBe('accepted');
    expect(acceptJson.message.metadataJson.resultingTradeOfferId).toBe(acceptJson.tradeOfferId);

    // Legacy /api/trades/:id/messages still works for the created trade
    const tradeMsgRes = await env.app.fetch(
      new Request(`http://localhost/api/trades/${acceptJson.tradeOfferId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({ body: 'Confirmed via counter-offer!' }),
      })
    );
    expect(tradeMsgRes.status).toBe(201);

    // 3. Missing-Hop Callout in shared Project Pool Lounge
    const poolRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: '3-Way Sprint Pool',
          description: 'Weekend barter sprint',
          visibility: 'shared',
        }),
      })
    );
    const poolId = ((await poolRes.json()) as { project: { id: string } }).project.id;

    const hopRes = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/project/${poolId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          card: {
            cardType: 'missing_hop_card',
            offeringItemName: 'Analog Delay Pedal',
            neededDescription: 'Looking for compact MIDI keyboard',
            neededCategory: 'Music & Audio',
          },
        }),
      })
    );
    expect(hopRes.status).toBe(201);
    const hopMsgId = ((await hopRes.json()) as { message: { id: string } }).message.id;

    const chloeQl = await env.app.fetch(
      new Request(`http://localhost/api/comms/rooms/project/${poolId}/quick-list`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: chloeCookie },
        body: JSON.stringify({ text: 'Offering Arturia MiniLab MIDI keyboard' }),
      })
    );
    const chloeItemId = (
      (await chloeQl.json()) as { createdItems: Array<{ id: string }> }
    ).createdItems[0]!.id;

    const fillRes = await env.app.fetch(
      new Request(
        `http://localhost/api/comms/rooms/project/${poolId}/cards/${hopMsgId}/action`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: chloeCookie },
          body: JSON.stringify({ action: 'fill', itemId: chloeItemId }),
        }
      )
    );
    expect(fillRes.status).toBe(200);
    const fillJson = (await fillRes.json()) as {
      message: { metadataJson: { status: string; filledByUserId: string; filledByItemId: string } };
    };
    expect(fillJson.message.metadataJson.status).toBe('filled');
    expect(fillJson.message.metadataJson.filledByUserId).toBe('user_chloe');
    expect(fillJson.message.metadataJson.filledByItemId).toBe(chloeItemId);
  });

  it('delivers Ed25519-signed federated messages across two nodes and rejects tampered payloads', async () => {
    const nodeA = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      baseUrl: 'http://localhost:4101',
      nodeName: 'Node Alpha',
      allowLocalPeers: true,
    });
    const nodeB = await createLocalTestEnvironment({
      dataDir: ':memory:',
      autoSeed: true,
      baseUrl: 'http://localhost:4102',
      nodeName: 'Node Beta',
      allowLocalPeers: true,
    });

    try {
      const bridgeFetch: typeof fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const req = input instanceof Request ? input : new Request(url, init);
        if (url.startsWith('http://localhost:4101')) {
          return nodeA.app.fetch(req);
        }
        if (url.startsWith('http://localhost:4102')) {
          return nodeB.app.fetch(req);
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      };

      // Fetch a local item on Node B to address via canonicalItemUri
      const bItemsRes = await nodeB.app.fetch(new Request('http://localhost:4102/api/items?limit=5'));
      const bItems = ((await bItemsRes.json()) as { items: Array<{ id: string; name: string }> })
        .items;
      const targetItem = bItems[0]!;

      const idA = await ensureNodeSigningIdentity(nodeA.ports.db);
      expect(idA).not.toBeNull();

      // Send a valid Ed25519-signed envelope from Node A -> Node B before Node A is a known/reachable peer -> 401
      const validEnvelope = {
        protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
        messageId: 'fed-msg-1',
        threadId: 'thread-alpha-beta-1',
        originNode: 'http://localhost:4101',
        originNodeName: 'Node Alpha',
        targetOriginNode: 'http://localhost:4102',
        canonicalItemUri: `http://localhost:4102/items/${encodeURIComponent(targetItem.id)}`,
        senderHandle: 'Alice Chen',
        senderUserId: 'user_alice',
        recipientHandle: 'Target Trader',
        body: 'Hello from Node Alpha! Interested in swapping.',
        sentAt: new Date().toISOString(),
        signature: '',
      };
      validEnvelope.signature = await signFederatedMessage(validEnvelope, idA!.privateKey);

      const unverifiedRes = await nodeB.app.fetch(
        new Request('http://localhost:4102/api/network/inbox', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(validEnvelope),
        })
      );
      expect(unverifiedRes.status).toBe(401);

      // Register Node A's publicKey in Node B's network_peers and test real /api/network/inbox verification
      const { remoteItems, networkPeers } = await import('../src/db/schema');
      await nodeB.ports.db.drizzle.insert(networkPeers).values({
        origin: 'http://localhost:4101',
        nodeId: 'bv-node-alpha',
        name: 'Node Alpha',
        publicKey: idA!.publicKey,
        status: 'active',
      });

      const resB = await nodeB.app.fetch(
        new Request('http://localhost:4102/api/network/inbox', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(validEnvelope),
        })
      );
      expect(resB.status).toBe(201);
      const resBJson = (await resB.json()) as { ok: boolean; roomKey: string };
      expect(resBJson.ok).toBe(true);
      expect(resBJson.roomKey).toBe('federated:thread-alpha-beta-1');

      // Tamper body -> signature verification must fail with 401
      const { receiveFederatedMessage } = await import('../src/core/comms/federated-inbox');
      const tampered = {
        ...validEnvelope,
        messageId: 'fed-msg-2',
        body: 'Tampered message body!',
      };
      const tamperedRes = await receiveFederatedMessage(nodeB.ports, tampered, bridgeFetch);
      expect(tamperedRes.ok).toBe(false);
      expect(tamperedRes.status).toBe(401);

      // Test outbound sendFederatedMessage from Node A -> Node B using bridgeFetch -> real /api/network/inbox
      const [peerRow] = await nodeA.ports.db.drizzle
        .insert(networkPeers)
        .values({
          origin: 'http://localhost:4102',
          nodeId: 'bv-node-beta',
          name: 'Node Beta',
          status: 'active',
        })
        .returning();
      const [remoteRow] = await nodeA.ports.db.drizzle
        .insert(remoteItems)
        .values({
          peerId: peerRow.id,
          originNode: 'http://localhost:4102',
          canonicalUri: `http://localhost:4102/items/${encodeURIComponent(targetItem.id)}`,
          remoteItemId: targetItem.id,
          intent: 'offer_trade',
          category: 'General',
          name: targetItem.name,
          description: 'Remote item',
          ownerHandle: 'Beta Trader',
          signatureVerified: true,
        })
        .returning();

      const outbound = await sendFederatedMessage(
        nodeA.ports,
        { id: 'user_alice', name: 'Alice Chen' },
        {
          remoteItemId: remoteRow.id,
          body: 'Outbound federated inquiry via sendFederatedMessage',
          currentOrigin: 'http://localhost:4101',
        },
        bridgeFetch
      );
      expect(outbound.ok).toBe(true);
      expect(outbound.delivered).toBe(true);
      expect(outbound.room?.scope).toBe('federated');
    } finally {
      await nodeA.close();
      await nodeB.close();
    }
  });

  it('enforces owner-only SSRF-safe project webhook bridges and formats Discord payloads', async () => {
    const projRes = await env.app.fetch(
      new Request('http://localhost/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          name: 'Bridged Makers Pool',
          description: 'Synced with Discord',
          visibility: 'shared',
        }),
      })
    );
    const projectId = ((await projRes.json()) as { project: { id: string } }).project.id;

    // Non-owner cannot create bridge
    const nonOwnerRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${projectId}/bridges`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: benCookie },
        body: JSON.stringify({
          kind: 'discord',
          label: 'Ben Bridge',
          webhookUrl: 'https://discord.com/api/webhooks/123/abc',
          events: ['item_added', 'missing_hop'],
        }),
      })
    );
    expect(nonOwnerRes.status).toBe(403);

    // SSRF guard when allowLocalPeers is false
    const prevAllow = env.ports.allowLocalPeers;
    env.ports.allowLocalPeers = false;
    const ssrfRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${projectId}/bridges`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          kind: 'webhook',
          label: 'Internal SSRF',
          webhookUrl: 'http://127.0.0.1:9999/hook',
          events: ['message'],
        }),
      })
    );
    expect(ssrfRes.status).toBe(400);
    env.ports.allowLocalPeers = prevAllow;

    // Valid Discord webhook bridge
    const createRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${projectId}/bridges`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: aliceCookie },
        body: JSON.stringify({
          kind: 'discord',
          label: 'Makers Discord',
          webhookUrl: 'https://discord.com/api/webhooks/999/token',
          events: ['missing_hop'],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const bridgeId = ((await createRes.json()) as { bridge: { id: string } }).bridge.id;

    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      captured.push({
        url,
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      return new Response(null, { status: 204 });
    };

    const dispatchRes = await dispatchProjectBridgeEvent(
      env.ports,
      projectId,
      'missing_hop',
      {
        title: 'Makers Pool · Missing Hop',
        detail: 'Need a soldering station to close 3-way loop',
        actorName: 'Alice Chen',
      },
      mockFetch
    );
    expect(dispatchRes.delivered).toBe(1);
    expect(dispatchRes.failed).toBe(0);
    expect(captured.length).toBe(1);
    expect(captured[0]!.body.content).toContain('Makers Pool');

    const delRes = await env.app.fetch(
      new Request(`http://localhost/api/projects/${projectId}/bridges/${bridgeId}`, {
        method: 'DELETE',
        headers: { cookie: aliceCookie },
      })
    );
    expect(delRes.status).toBe(200);
  });
});
