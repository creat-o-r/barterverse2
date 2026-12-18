# BarterVerse Decentralized Network (`barterverse/0.1`)

BarterVerse is designed so any community, makerspace, or neighborhood can run an independent node while remaining discoverable and interoperable across an open network.

## Node Profiles (`NODE_PROFILE`)

Set `NODE_PROFILE` in any environment (`full` default, or `protocol_only`):

- **`full`**: Runs the complete React SPA, Better Auth, matching engine (direct + 3-way cycles + BYO-AI), trade chat, and `barterverse/0.1` federation endpoints.
- **`protocol_only`**: Runs a headless protocol node exposing `GET /` (status card), `GET /.well-known/barterverse-node.json`, `GET /api/network/node`, `GET /api/network/feed`, `GET /api/network/peers`, `GET /api/network/remote-items`, `POST /api/network/verify`, `POST /api/network/sync`, and `GET /api/health` (returning `501` on full-app routes).

---

## Hosting Independent Nodes on Free Infrastructure

### 1. Vercel (1-Click Full Node or Protocol-Only)
Configured via [`vercel.json`](../vercel.json), [`api/index.ts`](../api/index.ts), and [`src/adapters/vercel.ts`](../src/adapters/vercel.ts):
- Database: **Neon Postgres** (provisioned directly via Vercel Marketplace with `vector`, `cube`, `earthdistance`, and `pg_trgm`).
- Auth URL: Auto-resolves from `BETTER_AUTH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL`, or request origin.
- Image Uploads: Supports S3/R2 (`S3_*`), Vercel Blob (`BLOB_READ_WRITE_TOKEN`), or zero-config inline data URLs (`<= 1.5 MB`).
- Trade Chat: Uses automatic 4-second HTTP polling fallback whenever WebSockets are unavailable.

### 2. Cloudflare Workers (Edge WebSockets + Durable Objects + Workers AI)
Configured via [`src/adapters/cloudflare.ts`](../src/adapters/cloudflare.ts) and [`wrangler.jsonc`](../wrangler.jsonc):
- Supports `NODE_PROFILE`, `BOOTSTRAP_PEERS`, `NODE_SIGNING_PRIVATE_KEY`, and dynamic `BETTER_AUTH_URL` fallback to request origin when unset.
- Scheduled cron (`*/15 * * * *`) enqueues `sync_peer_feeds` alongside background matching jobs.

### 3. Render / Docker / Self-Hosted
Configured via [`render.yaml`](../render.yaml), [`Dockerfile`](../Dockerfile), and [`src/adapters/server.ts`](../src/adapters/server.ts), or locally with embedded PGlite via [`src/adapters/local.ts`](../src/adapters/local.ts):

```bash
NODE_PROFILE=full BOOTSTRAP_PEERS=https://barterverse2.tlayenplatform.workers.dev PGLITE_DATA_DIR=.data/node npm start
```

---

## Wire Endpoints & Cryptographic Trust (`barterverse/0.1`)

### 1. Node Discovery (`GET /.well-known/barterverse-node.json`, `GET /api/network/node`)
Public CORS-enabled manifest advertising `protocolVersion`, `nodeId`, `name`, `origin`, `region`, `mode`, `profile`, `publicKey`, `keyAlgorithm: "Ed25519"`, `capabilities`, `endpoints`, and live `stats`.

### 2. Persisted Ed25519 Signed Feed (`GET /api/network/feed`)
Each node loads `NODE_SIGNING_PRIVATE_KEY` (optional base64url/JSON JWK) or generates and persists a WebCrypto Ed25519 keypair in `node_settings` so serverless cold starts keep the same identity. Every `PortableItemEnvelope` is signed canonically (without exposing emails, tokens, or exact `lat`/`lng`).

### 3. Peer Discovery, Conformance Testing & Sync
- **`BOOTSTRAP_PEERS`**: Comma-separated peer origins automatically probed and seeded into `network_peers` on startup/first request.
- **`POST /api/network/verify`**: Live protocol conformance checker validating SSRF safety, HTTP reachability, CORS headers, manifest schema, public feed privacy, and Ed25519 signatures.
- **`GET/POST/PATCH/DELETE /api/network/peers` & `POST /api/network/sync`**: Manage federated peers and sync signed peer feeds into `remote_items`.
- **`GET /api/network/remote-items`**: Searchable federated catalog exposed in Discover via the **Include federated network** toggle.

### 4. Portable Account Export & Import (`GET /api/network/export/me`, `POST /api/network/import/me`)
Authenticated users can export their profile preferences, locations, listings, and projects to JSON and import them cleanly on any other BarterVerse node (including inside **Open Lab → Network → Data Portability**).

### 5. Static / BYO-Stack Protocol-Only Kit
Any static site (GitHub Pages / Cloudflare Pages) or existing backend can join the network simply by serving `/.well-known/barterverse-node.json` and `/api/network/feed` with `Access-Control-Allow-Origin: *` and validating via Open Lab's **Protocol Conformance Tester**.
