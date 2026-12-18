import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bytesToBase64Url,
  signPortableEnvelope,
  verifyPortableEnvelope,
} from '../src/core/network/crypto';
import {
  buildOneClickDeployLinks,
  type PortableItemEnvelope,
  type ProtocolConformanceReport,
} from '../src/core/network/protocol';

interface SpawnedNode {
  baseUrl: string;
  proc: ChildProcess;
  stop: () => Promise<void>;
}

async function spawnNodeProcess(opts: {
  port: number;
  env: Record<string, string>;
}): Promise<SpawnedNode> {
  const tsxCli = path.resolve(process.cwd(), 'node_modules/tsx/dist/cli.mjs');
  const baseUrl = `http://127.0.0.1:${opts.port}`;
  let logs = '';

  const proc = spawn(process.execPath, [tsxCli, 'src/adapters/local.ts'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: String(opts.port),
      PGLITE_DATA_DIR: ':memory:',
      BETTER_AUTH_URL: baseUrl,
      NODE_ENV: 'development',
      ENVIRONMENT: 'development',
      ...opts.env,
    },
  });

  proc.stdout?.on('data', (chunk) => {
    logs += String(chunk);
  });
  proc.stderr?.on('data', (chunk) => {
    logs += String(chunk);
  });

  const stop = async () => {
    if (proc.exitCode !== null) return;
    proc.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          // Ignore already exited
        }
        resolve();
      }, 3000);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Node process on port ${opts.port} exited early (${proc.exitCode}):\n${logs}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return { baseUrl, proc, stop };
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  await stop();
  throw new Error(`Timed out waiting for node on ${baseUrl}:\n${logs}`);
}

async function signInRemote(baseUrl: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const rawCookie = res.headers.get('set-cookie') ?? '';
  return rawCookie.split(';')[0] ?? '';
}

describe('Decentralized Nodes, 1-Click Links, Ed25519 Feeds & Separate-Env Federation', () => {
  describe('Unit checks: 1-Click deploy URLs & Ed25519 envelope signatures', () => {
    it('builds Vercel (with Neon), Cloudflare, and Render links for full and protocol_only profiles', () => {
      const fullWithBootstrap = buildOneClickDeployLinks('https://hub.example.org', {
        profile: 'full',
        linkBootstrapPeer: true,
      });
      expect(fullWithBootstrap.vercelUrl).toContain('vercel.com/new/clone');
      expect(fullWithBootstrap.vercelUrl).toContain('neon');
      expect(fullWithBootstrap.vercelUrl).toContain('project-name=barterverse-node');
      expect(fullWithBootstrap.cloudflareUrl).toContain('deploy.workers.cloudflare.com');
      expect(fullWithBootstrap.renderUrl).toContain('render.com/deploy');
      expect(fullWithBootstrap.dockerCommand).toContain('NODE_PROFILE=full');
      expect(fullWithBootstrap.dockerCommand).toContain('BOOTSTRAP_PEERS="https://hub.example.org"');

      const protoOnly = buildOneClickDeployLinks('https://hub.example.org', {
        profile: 'protocol_only',
        linkBootstrapPeer: false,
      });
      expect(protoOnly.vercelUrl).toContain('project-name=barterverse-protocol-node');
      expect(protoOnly.dockerCommand).toContain('NODE_PROFILE=protocol_only');
      expect(protoOnly.dockerCommand).not.toContain('BOOTSTRAP_PEERS=');
    });

    it('signs PortableItemEnvelope payloads with Ed25519 and rejects tampered fields', async () => {
      const kp = (await crypto.subtle.generateKey(
        { name: 'Ed25519' },
        true,
        ['sign', 'verify']
      )) as CryptoKeyPair;
      const pubB64 = bytesToBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));

      const envelope: PortableItemEnvelope = {
        protocolVersion: 'barterverse/0.1',
        canonicalUri: 'https://node-b.example.org/items/item_1',
        originNode: 'https://node-b.example.org',
        itemId: 'item_1',
        intent: 'offer_trade',
        itemKind: 'physical',
        flexibility: 'category',
        condition: 'good',
        category: 'Electronics',
        name: 'Keychron Q1',
        description: 'Clean mechanical keyboard',
        imageUrls: [],
        specifications: { brand: 'Keychron', switch: 'Brown' },
        estimatedValueTier: 3,
        deliveryMethods: ['public_meetup'],
        displayArea: 'Seattle',
        desiredCategories: ['Music & Audio'],
        desiredSummary: 'Audio interface',
        ownerHandle: 'Alice',
        ownerTrust: { ratingAvg: 4.9, tradesCompleted: 7 },
        updatedAt: '2026-12-18T00:00:00.000Z',
      };

      const sig = await signPortableEnvelope(envelope, kp.privateKey);
      const signedEnvelope: PortableItemEnvelope = { ...envelope, signature: sig };

      expect(await verifyPortableEnvelope(signedEnvelope, pubB64)).toBe(true);

      const tampered: PortableItemEnvelope = {
        ...signedEnvelope,
        description: 'Tampered description injected by relay',
      };
      expect(await verifyPortableEnvelope(tampered, pubB64)).toBe(false);
    });
  });

  describe('Separate-Environment Multi-Process HTTP Federation', () => {
    let nodeA: SpawnedNode | null = null;
    let nodeB: SpawnedNode | null = null;
    let nodeC: SpawnedNode | null = null;

    beforeAll(async () => {
      nodeA = await spawnNodeProcess({
        port: 4271,
        env: {
          NODE_NAME: 'Node Alpha',
          NODE_MODE: 'federated',
          ALLOW_LOCAL_PEERS: 'true',
          AUTO_SEED: 'true',
        },
      });
      nodeB = await spawnNodeProcess({
        port: 4272,
        env: {
          NODE_NAME: 'Node Beta',
          NODE_MODE: 'standalone',
          AUTO_SEED: 'true',
        },
      });
      nodeC = await spawnNodeProcess({
        port: 4273,
        env: {
          NODE_NAME: 'Headless Relay',
          NODE_PROFILE: 'protocol_only',
          AUTO_SEED: 'false',
        },
      });
    }, 90_000);

    afterAll(async () => {
      await Promise.all([nodeA?.stop(), nodeB?.stop(), nodeC?.stop()]);
    });

    it(
      'publishes distinct Ed25519 keys, verifies conformance, syncs signed feeds, and migrates accounts across isolated nodes',
      async () => {
        const aUrl = nodeA!.baseUrl;
        const bUrl = nodeB!.baseUrl;
        const cUrl = nodeC!.baseUrl;

        // 1. Distinct Ed25519 public keys on separate nodes
        const [manifestA, manifestB] = await Promise.all([
          fetch(`${aUrl}/.well-known/barterverse-node.json`).then((r) => r.json()) as Promise<{
            name: string;
            profile: string;
            publicKey: string | null;
            keyAlgorithm: string | null;
          }>,
          fetch(`${bUrl}/.well-known/barterverse-node.json`).then((r) => r.json()) as Promise<{
            name: string;
            profile: string;
            publicKey: string | null;
            keyAlgorithm: string | null;
          }>,
        ]);

        expect(manifestA.name).toBe('Node Alpha');
        expect(manifestB.name).toBe('Node Beta');
        expect(manifestA.profile).toBe('full');
        expect(manifestB.profile).toBe('full');
        expect(manifestA.keyAlgorithm).toBe('Ed25519');
        expect(manifestB.keyAlgorithm).toBe('Ed25519');
        expect(manifestA.publicKey).toBeTruthy();
        expect(manifestB.publicKey).toBeTruthy();
        expect(manifestA.publicKey).not.toBe(manifestB.publicKey);

        // 2. Live protocol conformance verification from Node A -> Node B
        const verifyRes = await fetch(`${aUrl}/api/network/verify`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ origin: bUrl }),
        });
        expect(verifyRes.status).toBe(200);
        const report = (await verifyRes.json()) as ProtocolConformanceReport;
        expect(report.passed).toBe(true);
        expect(report.sampleItemsCount).toBeGreaterThan(0);
        const sigCheck = report.checks.find((c) => c.id === 'envelope_signatures');
        expect(sigCheck?.status).toBe('pass');

        // 3. Register Node B on Node A as admin, sync feed, verify signed remote_items
        const adminCookieA = await signInRemote(aUrl, 'admin@barter.local', 'barter1234');
        const addPeerRes = await fetch(`${aUrl}/api/network/peers`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookieA },
          body: JSON.stringify({ origin: bUrl }),
        });
        expect(addPeerRes.status).toBe(201);
        const addedPeer = (await addPeerRes.json()) as {
          peer: { status: string; publicKey: string | null };
          reachable: boolean;
        };
        expect(addedPeer.reachable).toBe(true);
        expect(addedPeer.peer.status).toBe('active');
        expect(addedPeer.peer.publicKey).toBe(manifestB.publicKey);

        const syncRes = await fetch(`${aUrl}/api/network/sync`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: adminCookieA },
          body: JSON.stringify({}),
        });
        expect(syncRes.status).toBe(200);
        const syncSummary = (await syncRes.json()) as {
          syncedPeers: number;
          upsertedItems: number;
          rejectedItems: number;
        };
        expect(syncSummary.syncedPeers).toBe(1);
        expect(syncSummary.upsertedItems).toBeGreaterThan(0);
        expect(syncSummary.rejectedItems).toBe(0);

        const remoteRes = await fetch(`${aUrl}/api/network/remote-items`);
        expect(remoteRes.status).toBe(200);
        const remoteData = (await remoteRes.json()) as {
          items: Array<{ originNode: string; signatureVerified: boolean; canonicalUri: string }>;
        };
        expect(remoteData.items.length).toBeGreaterThan(0);
        expect(
          remoteData.items.every(
            (it) => it.originNode === bUrl && it.signatureVerified === true && it.canonicalUri.startsWith(bUrl)
          )
        ).toBe(true);

        // 4. Account portability: export Alice from Node B -> import into fresh user on Node A
        const aliceCookieB = await signInRemote(bUrl, 'alice@barter.local', 'barter1234');
        const exportRes = await fetch(`${bUrl}/api/network/export/me`, {
          headers: { cookie: aliceCookieB },
        });
        expect(exportRes.status).toBe(200);
        const exportBundle = (await exportRes.json()) as {
          items: Array<unknown>;
          locations: Array<unknown>;
        };
        expect(exportBundle.items.length).toBeGreaterThan(0);

        const signupRes = await fetch(`${aUrl}/api/auth/sign-up/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: 'Migrated Trader',
            email: `migrated-${Date.now()}@barter.local`,
            password: 'securepassword123',
          }),
        });
        expect(signupRes.status).toBe(200);
        const migratedCookieA = (signupRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
        const migratedUser = (await (
          await fetch(`${aUrl}/api/me`, { headers: { cookie: migratedCookieA } })
        ).json()) as { user: { id: string } };

        const importRes = await fetch(`${aUrl}/api/network/import/me`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: migratedCookieA },
          body: JSON.stringify(exportBundle),
        });
        expect(importRes.status).toBe(200);
        const importSummary = (await importRes.json()) as {
          ok: boolean;
          importedItems: number;
        };
        expect(importSummary.ok).toBe(true);
        expect(importSummary.importedItems).toBeGreaterThan(0);

        const migratedItemsRes = await fetch(
          `${aUrl}/api/items?ownerId=${encodeURIComponent(migratedUser.user.id)}`
        );
        const migratedItemsJson = (await migratedItemsRes.json()) as { items: Array<unknown> };
        expect(migratedItemsJson.items.length).toBeGreaterThan(0);

        // 5. Headless NODE_PROFILE=protocol_only node behavior on Node C
        const [homeResC, manifestResC, feedResC, itemsBlockedResC] = await Promise.all([
          fetch(`${cUrl}/`),
          fetch(`${cUrl}/.well-known/barterverse-node.json`),
          fetch(`${cUrl}/api/network/feed`),
          fetch(`${cUrl}/api/items`),
        ]);
        expect(homeResC.status).toBe(200);
        const homeHtmlC = await homeResC.text();
        expect(homeHtmlC).toContain('protocol_only');

        expect(manifestResC.status).toBe(200);
        const manifestJsonC = (await manifestResC.json()) as { profile: string };
        expect(manifestJsonC.profile).toBe('protocol_only');

        expect(feedResC.status).toBe(200);
        expect(itemsBlockedResC.status).toBe(501);
      },
      60_000
    );
  });
});
