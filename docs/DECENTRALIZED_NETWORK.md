# BarterVerse Decentralized Network (`barterverse/0.1`)

BarterVerse is designed so any community, makerspace, or neighborhood can run an independent node while remaining discoverable and interoperable across an open network.

## Phase 1 (Implemented in `barterverse/0.1`)

### 1. Node Discovery (`GET /.well-known/barterverse-node.json`, `GET /api/network/node`)
Public CORS-enabled JSON manifest advertising:
- `protocolVersion`: `'barterverse/0.1'`
- `nodeId`, `name`, `origin`, `region`, `mode` (`'standalone' | 'federated'`)
- `openSourceRepo` & `license` (`all rights reserved`)
- `capabilities`: `['multi-party-cycles', 'byo-ai-zero-vault', 'portable-export', 'open-feed', 'collaborative-qa']`
- `endpoints` & live public counts (`publicItems`, `activePeers`, `openProposals`)

### 2. Portable Public Listing Feed (`GET /api/network/feed`)
Public CORS-enabled paginated feed of `available` items owned by `public` users serialized as `PortableItemEnvelope` objects (`canonicalUri`, `originNode`, `itemId`, `intent`, `itemKind`, `flexibility`, `condition`, `category`, `name`, `description`, `specifications`, `estimatedValueTier`, `deliveryMethods`, `displayArea`, `desiredCategories`, `desiredSummary`, `ownerHandle`, `ownerTrust`, `updatedAt`).

Privacy & safety invariants:
- Never exposes user emails, password/session hashes, blocked user lists, or exact `lat`/`lng` coordinates.

### 3. Peer Node Registry (`GET/POST /api/network/peers`, `PATCH/DELETE /api/network/peers/:id`)
- Authenticated users can propose HTTPS peer origins.
- `validateSafePeerOrigin` blocks non-HTTPS URLs, embedded credentials, `localhost`, `.local`/`.internal`, loopback, link-local (`169.254.*`), and RFC1918 private IPs before `probePeerManifest` fetches `/.well-known/barterverse-node.json` with a 3s timeout.
- New peers start as `proposed` (or `active` when proposed by an admin and reachable) and can be moderated by node admins.

### 4. User Data Portability (`GET /api/network/export/me`)
Authenticated users can download a portable JSON bundle containing their profile preferences, saved locations, listings, and projects at any time.

---

## Roadmap

- **Phase 2 (Signed Envelopes & Remote Index)**: Node Ed25519 keypair publication in `/.well-known/barterverse-node.json` (`publicKey`), signed `PortableItemEnvelope` payloads, and scheduled peer feed syncing into a remote-item search cache.
- **Phase 3 (Federated Multi-Party Cycles & Identity)**: Cross-node `trade_offers` state machine with signed leg commitments and portable user DIDs / WebCrypto identity proofs.
