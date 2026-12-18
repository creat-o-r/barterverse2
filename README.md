# BarterVerse v2

Deployment-agnostic multi-party barter marketplace with pluggable matching, zero-vault client BYO-AI, and an open decentralized node foundation (`barterverse/0.1`).

## 60-Second Zero-Docker Quickstart

```sh
npm install
npm run dev
```

Runs locally with embedded PGlite (`pgvector`, `cube`, `earthdistance`, `pg_trgm`), in-memory WebSockets, local disk uploads, and deterministic seeded demo accounts.

## Verify Everything

```sh
npm run verify   # typecheck, Vitest unit/integration suite, Vite build, Playwright E2E
```

## Subtle Collaborative Design, Testing & Development

Main bartering flows stay uncluttered by default. Optional collaboration tools live in the quiet **Open Lab & Network** footer (`Co-Design`, `Growth & Roles`, `Test Lab`, `Network`):

- **Co-Design & Dev**: Propose and upvote concise design RFCs or dev ideas, or draft them directly to GitHub.
- **Growth & Roles**: Coordinate viral swap pools, 3-way cycle recruitment, gift-it-forward drops, and Swap Sprints by claiming modular contributor roles and proposing growth campaigns.
- **Test Lab**: Run a Golden Benchmark sanity check, toggle **Optional QA Mode** (adds subtle strategy tags and `"Suggest test"` actions inside Matches), and submit collaborative test cases.
- **Network**: Inspect this node's open manifest, propose peer nodes, and export your own account data as portable JSON.

See [SPEC.md](./SPEC.md), [CONTRIBUTING.md](./CONTRIBUTING.md), [docs/VIRAL_GROWTH_STRATEGY.md](./docs/VIRAL_GROWTH_STRATEGY.md), and [docs/DECENTRALIZED_NETWORK.md](./docs/DECENTRALIZED_NETWORK.md).

## Decentralized Node Endpoints (`barterverse/0.1`)

- `GET /.well-known/barterverse-node.json` — Open node discovery manifest (CORS `*`).
- `GET /api/network/feed` — Portable public listing envelopes (no private emails or exact coordinates).
- `GET /api/network/peers` / `POST /api/network/peers` — SSRF-guarded peer node directory.
- `GET /api/network/export/me` — Authenticated user portable JSON export.

## Self-Hosting Targets

- **Local / Zero-Docker**: `npm run start` (`src/adapters/local.ts` + PGlite)
- **Single-Box Node / Docker VPS**: `docker compose up` (`src/adapters/server.ts` + Postgres + S3/R2)
- **Cloudflare Workers + Neon**: `npm run cf:deploy` (`src/adapters/cloudflare.ts` + Durable Objects + R2)

## License

all rights reserved
