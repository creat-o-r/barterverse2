# BarterVerse v2 — Deployment-Agnostic Clean-Sheet Product & Technical Specification (`SPEC.md`)

> **Design Principle**: Preserve 100% of the *product capabilities and matching rules* harvested from `creat-o-r/Barterverse`, eliminate **every** legacy holdover and serverless trap, keep **~95% of the codebase 100% runtime- and host-agnostic** (pure WinterCG Web Standards + Hono + Vite/React 19 + Drizzle Postgres), support **many pluggable matching approaches** (deterministic, hybrid vector, fast AI, top-tier frontier AI, learned LTR, and zero-vault user-brought AI subscriptions/local models) with **semi-automatic scoring & learning**, and build the entire system in a **single unified pass (zero throwaway MVP phases)** at **\$0/month**.

---

## 1. Clean-Sheet Audit: Legacy Holdovers & Serverless Traps Eliminated

| Area | Legacy Holdover / Trap (Removed) | Clean-Sheet Replacement | Why |
| :--- | :--- | :--- | :--- |
| **Core Topology** | Vendor-coupled serverless glue & 4-package monorepo ceremony | **Single flat TypeScript repo** (`src/core`, `src/db`, `src/adapters`, `src/client`) on WinterCG Web Standards (`Request`/`Response`, `fetch`, `WebCrypto`) + **4 thin host ports** (`Db`, `RealtimeHub`, `ObjectStore`, `JobRunner`) | Zero TS project-reference ceremony; deploys unmodified to **Local PGlite (0-Docker)**, **Single-Box Docker/Bun/Node VPS** (Oracle Always Free ARM / Hetzner), or **Cloudflare Workers + Neon**. |
| **Web + API** | Next.js + `@opennextjs/cloudflare` shim + fragile crawler UA sniffing | **Vite + React 19 SPA** + **Hono TypeScript API** (typed RPC via `hono/client`) + **10-line runtime-agnostic `<!--OG_TAGS-->` HTML template injector** on `/items/:id` | Runs at **<1 ms CPU**, \$0, commercial-OK; template injection works identically across Cloudflare Workers, Bun, and Node for every link previewer without `HTMLRewriter` vendor lock-in. |
| **Database & Geo** | Supabase 7-day pause + heavyweight `PostGIS` WKB overhead | **Standard Postgres 16/17** (`pgvector` + `cube` + `earthdistance` + `pg_trgm` + `tsvector`) via **Drizzle ORM (`pg-core`)** | Plain `lat`/`lng` + `earthdistance` GiST indexes run identical `<1 ms` SQL across **PGlite (WASM)**, **Neon Free** (1 GB, 10 branches, paired with Cloudflare **Hyperdrive + Worker Smart Placement**), and **Self-Hosted Postgres**. |
| **Auth** | Firebase / Supabase lock-in & pure-JS `scrypt` 10 ms CPU crash (`Error 1102`) | **Better Auth** in Postgres with native C++ **`node:crypto` `scryptSync`** override (`nodejs_compat` on Workers, native on Node/Bun), email verification, Google OAuth, `user`/`admin` RBAC | **\$0 forever**, zero MAU caps, avoids pure-JS `scrypt` CPU exhaustion on CF Workers Free, portable across every JS host. |
| **Realtime Chat** | Firestore listeners / dual-write DO + Neon split-brain (burns Neon's 100 CU-hr/mo cap) | **`RealtimeHub` + `ChatStore` port**: on Cloudflare, **Durable Objects (WebSocket Hibernation + authoritative DO SQLite)** with batched idle/close archival to Postgres; on Node/Bun, native WebSockets + Postgres `chat_messages` (`LISTEN/NOTIFY`); on Local/CI, in-memory WS + PGlite | Eliminates Neon wakeups on every chat message, prevents DO↔Postgres split-brain, keeps idle hibernated sockets at **0 compute**, and works identically on VPS/local. |
| **Images** | `placehold.co` / `@aws-sdk` bundle bloat / DB-coupled buckets | **`ObjectStore` port** via 4 KB Web-Standard **`aws4fetch`** (any S3-compatible bucket: Cloudflare R2, S3, Backblaze B2, MinIO) or streaming R2 binding (`env.BUCKET.put` at `<0.3 ms` CPU with magic-byte MIME + max-size enforcement), and local disk in dev | **10 GB free storage & \$0 egress** on R2 without S3 SDK bloat; enforces byte limits and MIME signatures cleanly. |
| **Matching Architecture** | Separate `Simple` vs `Advanced` codebases + slow synchronous on-read LLM calls | **Pluggable `MatcherRegistry`** inside one invariant safety/graph pipeline + **Write-Time Bidirectional Edge Materialization** via Postgres `background_jobs` outbox | Eliminates stale `match_cache`, ensures complete graph edges for 2-way & 3-way cycles (`A→B→C→A`), keeps read latency `<15 ms`, and avoids CF Free's 50-subrequest limit. |
| **AI & BYO Subscriptions** | Google Genkit `1.8.0` + hardcoded `gemini-1.5-pro` | **Unified thin TS adapters** (Platform Free Tier + Frontier Escalation) + **Zero-Vault Client BYO-AI** (OpenRouter PKCE OAuth, `"Sign in with ChatGPT"` `chatgpt.tokens.use.direct`, Hugging Face OAuth, Puter.js, Chrome Built-in Gemini Nano `LanguageModel` JSON Schema, Local Ollama, and browser-only BYO keys) | Sub-ms cold start, zero server-side key vault liability, 0 Worker CPU for user-brought models, and access to frontier reasoning models without breaking \$0 hosting. |
| **Evaluation & Learning** | Passive conformal martingale (starves at low marketplace volume) | **3-Loop Semi-Automatic Scoring & Learning Engine** (Golden Fixture Suite + Frontier LLM-as-a-Judge audits + Team-Draft Interleaving & Behavioral Reward Funnel + In-TS Logistic Weight & Monotonic Calibration Fitter with 1-Click Admin Promotion Gate) | Delivers real accuracy metrics and automated edge-case hardening from Day 1, without needing thousands of completed trades first. |
| **Item Model & Trades** | Conflicting booleans (`listingType`, `isGiftItForward`, `openToAnyOpportunity`), string dates, offer-only graph starvation, premature `pending` locks | Discriminated **`intent`**, **`flexibility`**, **`item_kind`**, **`condition`**, native **`timestamptz`**, **inline linked return-wants**, and **atomic N-party consensus locking** (`SELECT ... FOR UPDATE` only when the final participant accepts) | Impossible states are unrepresentable; offer-only users don't starve cycles; one ghosting participant in a 3-way cycle cannot freeze others' inventory. |
| **Projects, Sharing & Ops** | NoSQL arrays (`itemIds[]`, `sharedWith[]`), `localStorage` share counter, `window.console` patching, Tailwind v3 | Relational `project_items`/`project_members`, native **Web Share API** + Copy Link + 3 fallbacks, structured JSON logs + DB telemetry + optional Sentry Free, **Tailwind CSS v4 + shadcn/ui (Radix) + `Manrope` / `Inter`** | Indexed SQL permission guards (`<= 1` unique owner delete rule), clean modern WCAG 2.1 AA UI, zero console monkey-patching. |

---

## 2. Product Capabilities & Domain Rules

### 2.1 Core Barter Value Proposition
1. **Solve Double Coincidence of Wants**: Direct 1:1 swaps (`A ↔ B`), multi-item bundles, and multi-party barter cycles (`A → B → C → A`).
2. **Fair Non-Monetary Matching**: Evaluates item descriptions, condition, structured specs, logistics, and perceived value parity.
3. **Zero-Friction Coordination**: Verifies location, delivery method, timing, and user constraints *before* users negotiate.

### 2.2 Auth, Profiles & Preferences
- **Auth (Better Auth)**: Email/password (verified before trading, using `node:crypto` `scryptSync`), password reset, Google OAuth, session cookies, `user` / `admin` RBAC.
- **User Profile**: `name`, `bio`, `avatarUrl`, `privacy` (`'public' | 'members_only' | 'private'`), `ratingAvg`, `tradesCompleted`, `"New Trader"` badge (`tradesCompleted < 3`).
- **Saved Locations (`user_locations`)**: Reusable named places with geocoded coordinates (`lat`, `lng`, display neighborhood, `isDefault`).
- **User Preferences (Structured Columns + Typed JSONB)**:
  - `motivations[]`: `'help_others' | 'maximize_trades' | 'convenience' | 'community' | 'unique_finds'`
  - `locationSensitive`: boolean + `maxDistanceKm` (default e.g. `25` km when sensitive) + `locationNotes`
  - `tradeTiming`: `'simultaneous' | 'staged' | 'flexible'`
  - `openToThirdParty`: boolean (enables 3-way+ cycles and 3rd-party fulfillment)
  - `openToChainDelivery`: boolean (enables multi-hop physical handoff)
  - `defaultDeliveryMethods[]`: `'pickup' | 'ship' | 'local_delivery' | 'public_meetup' | 'digital'`
  - `minMatchScore`: numeric `0.00–1.00` (UI presets: `Exploratory ≥ 0.40`, `Good ≥ 0.60`, `Strong ≥ 0.80`; default `0.40`)
  - `autoInferPreferences`: boolean (opt-in behavioral preference updates)
  - `preferredMatcherStrategy`: optional strategy ID (e.g., `'auto'`, `'det_hybrid_rrf@v1'`, `'fast_llm_edge@v1'`, `'user_byo_oauth@v1'`)

### 2.3 Clean Item Model, Linked Return-Wants & Quick-List
- **Discriminated Intent** (eliminates impossible states):
  - `'offer_trade'`: Offering an item/service in exchange for value
  - `'offer_gift'`: Gift It Forward — offering freely with no return expected
  - `'want'`: Seeking an item/service
- **Core Attributes**:
  - `itemKind`: `'physical' | 'service' | 'digital'` *(digital & remote services automatically bypass physical distance constraints)*
  - `flexibility`: `'strict' | 'category' | 'any'` *(replaces `openToAnyOpportunity`)*
  - `condition`: `'new' | 'like_new' | 'good' | 'fair' | 'for_parts' | 'not_applicable'`
  - `category`, `name`, `description`, `imageUrls[]` (up to 5 via `ObjectStore`), `specifications` (JSONB key-value pairs)
  - `status`: `'available' | 'pending' | 'traded' | 'archived'`
  - `estimatedValueTier`: `1..5` (optional user-set or AI-inferred band for fair multi-hop chain checks)
- **Clean Logistics**:
  - `locationId` (optional FK to `user_locations`) + canonical denormalized `lat` / `lng` (`doublePrecision`, indexed via `earthdistance`/`cube`) + `displayArea`
  - `deliveryMethods[]`, `availableFrom`, `availableUntil`, `fixedDate` (real `timestamptz`), `logisticsNotes`
- **Graph-Density Rule (Inline Linked Return-Wants)**:
  - Creating an `'offer_trade'` (in the standard listing form or `/quick-list`) includes an inline *"What would you take in return?"* prompt that auto-spawns linked `'want'` items (linked via `linked_offer_id`) or captures `desired_categories` + `desired_embedding` in a single step—preventing offer-only users from starving 2-way and 3-way cycles.
- **AI Listing Assist & Quick-List (`/quick-list`)**:
  - Fast classification (`intent`, `category`, `itemKind`, `estimatedValueTier`, plus suggested return-wants) via platform edge classifier or user's connected BYO-AI.
  - Conversational Quick-List flow + grouping by user Projects + **"Save Chat as Project"**.

### 2.4 Discovery, Search & Sharing
- Paginated browsing (20/page) with hybrid semantic (`pgvector`) + full-text (`tsvector`/`pg_trgm`) search.
- Filters: `intent`, `category`, `itemKind`, `condition`, `earthdistance` radius (`earth_distance(ll_to_earth(lat, lng), ...)`), compatible delivery methods, minimum match score.
- Sort: best match, newest, closest, highest-rated owner.
- Sharing: Native **Web Share API (`navigator.share`)** + Copy Link + top 3 universal fallbacks, backed by runtime-agnostic dynamic OpenGraph/Twitter meta injection (`<!--OG_TAGS-->`) on `/items/:id`.

### 2.5 Collaborative Shared Projects
- **Purpose**: Bundle related Offers & Wants into private collections or open collaborative community swaps (e.g., *"Neighborhood Tool Share"*, *"Studio Build"*).
- **Relational Tables**: `projects` (`id`, `owner_id`, `name`, `description`, `visibility`: `'private' | 'shared'`), `project_items` (`project_id`, `item_id`, `added_by_user_id`), `project_members` (`project_id`, `user_id`, `role`).
- **Exact Authorization Rules**:
  - `private`: Only owner can view, add/remove items, edit, or delete.
  - `shared`: Any authenticated user can contribute their own items; item owner can remove their own item; project owner can remove any item; **project owner can delete a shared project only if it contains items from `<= 1` unique item owner**.

### 2.6 Trade Execution, Atomic Multi-Party Consensus, Realtime Chat & Trust
- **Unified Trade Schema (`trade_offers` + `trade_legs` + `trade_participants`)**:
  - Cleanly represents 1:1 swaps, multi-item bundles, gifts (1 leg), and N-party circular trades (`A → B → C → A`, N legs), with per-participant `accepted_at` / `completed_at` and a mandatory `expires_at` TTL.
  - **Anti-Griefing Atomic Lock Rule**: Items remain `'available'` while collecting participant signatures on a pending proposal. **Only when the final (`N`-th) participant accepts** does a single `SELECT ... FOR UPDATE` transaction verify all `N` items are still `'available'`, atomically lock all `N` items to `'pending'`, transition the trade to `'accepted'`, and auto-cancel competing open proposals referencing those items.
  - **Completion**: Moving to `'completed'` requires confirmation from every participant, transitions items to `'traded'`, and increments `tradesCompleted`. Any participant can reject/cancel prior to completion (`rejected` | `cancelled` | `expired`).
- **Realtime Trade Chat (`RealtimeHub` + `ChatStore` port)**:
  - Scoped to a `trade_offer` (supports 2-party or 3-party group rooms natively) with typing indicators and inline AI Trade Negotiator + Smart Suggestion Tool (queries real DB items & verified cycles).
  - On Cloudflare, Durable Object SQLite + WebSocket Hibernation is authoritative during active chats and batches archival to Postgres; on Node/Bun/Local, native/in-memory WebSockets persist directly to Postgres `chat_messages`.
- **Ratings & Moderation**:
  - Post-completion 1–5 star ratings + structured breakdown (`responsiveness`, `accuracy`, `communication`) + comment.
  - Bidirectional `user_blocks`, report item/user (`moderation_reports`), automated AI safety check on create, Admin moderation queue.

---

## 3. Pluggable Multi-Strategy Matching Architecture & Zero-Vault BYO-AI

No separate legacy `Simple` vs. `Advanced` codebases. One invariant safety & graph wrapper surrounds a pluggable **`MatcherRegistry`** (`src/core/matchers/`), allowing many scoring strategies to coexist, compete, and improve over time:

```text
Item Write (create/edit)
  └─▶ Compute 384-dim embedding (+ desired_embedding if offer_trade)
      + normalize lat/lng + generate search_tsv + enqueue `materialize_edges` job
      └─▶ Background outbox scores Top-K Outbound & Inbound edges in 1 batched call
          and persists calibrated directed weights in `match_edges`

Match Query (User A, Item A, optional strategy override)
  │
  ▼
[STAGE 1: Hard Eligibility Guard — 100% Deterministic SQL + earthdistance, $0]
  • status = 'available' AND owner_id != User A AND id != Item A
  • Exclude blocked users (bidirectional)
  • Intent compatibility:
      - want ↔ offer_trade / offer_gift
      - offer_gift ↔ want (never offer_gift ↔ offer_trade unless flexibility='any')
      - offer_trade ↔ want (or offer_trade ↔ offer_trade only if flexibility='any')
  • Logistics compatibility:
      - digital/service ↔ remote OK
      - physical: deliveryMethods overlap (ship↔ship OR earth_distance <= maxDistanceKm)
        relaxed if !locationSensitive OR openToThirdParty=true
  • Temporal window compatibility: fixedDate / availableFrom..availableUntil overlap

  │
  ▼
[STAGE 2: Hybrid Semantic + Lexical Recall — <20 ms, $0]
  • Reciprocal Rank Fusion (RRF) in Postgres:
      1. pgvector cosine similarity (HNSW index)
      2. tsvector + pg_trgm keyword/fuzzy similarity
      3. Category + specification JSONB overlap bonus
  • Emits Top 30–50 verified candidates

  │
  ▼
[STAGE 3A: Pluggable MatcherRegistry — Strategy Execution & Calibration]
  • Reads pre-materialized `match_edges` (<15 ms) OR executes selected strategy
  • Every strategy returns calibrated signals in [0, 1]:
      - p_fulfill   : Does offer satisfy want + condition + specs + negations?
      - p_logistics : Are unstructured logistics/location notes compatible?
      - p_fairness  : Perceived barter value parity (1.0 = fair, drops if lopsided)
      - p_synergy   : Cross-category appeal when flexibility != 'strict'
      - dealbreakers[] & optional bundleAdjustment (real available item IDs)

  │
  ▼
[STAGE 3B: Deterministic Reciprocity & Multi-Party Cycle Solver — 100% Deterministic, $0]
  • 2-Way Reciprocity (`reciprocalItemId`): Exact SQL join checking User B's available
    offers against User A's wants / linked return-wants via `match_edges`. Zero hallucinated IDs.
  • 3-Way / N-Way Cycles (A → B → C → A): Bounded DFS / recursive CTE (depth ≤ 3, extendable
    to 4) over `match_edges` for `openToThirdParty=true` users:
      - Cycle probability: P(A→B) * P(B→C) * P(C→A) ≥ cycle_threshold
      - Zero-drift value conservation: every hop's fairness stays within tolerance
  • Gift Override: verified direct `want ↔ offer_gift` boosts score to ≥ 0.90
  • Motivation weights, flexibility (`strict`/`category`/`any`), timing (`simultaneous`/`staged`)
  • Strictly gates `finalScore >= User A.minMatchScore` & logs `match_impressions`

  │
  ▼
[STAGE 4: On-Demand Generative Co-Pilot (Server Free Tier or Client BYO-AI)]
  • `explainMatchRationale`, `tradeNegotiationChat` + `smartSuggestionTool`, `inferUserPreferences`
```

### 3.1 Built-In `MatcherRegistry` Strategies (Extensible via One Strategy File)
Every strategy implements a single contract (`id`, `version`, `executionTarget: 'server' | 'client'`, `costTier`, `scoreBatch()`, `calibrate()`):

1. **`det_fts_rules@v1`** *(Pure Deterministic Baseline)*: SQL/FTS + category/spec/condition/value-tier heuristics (`<10 ms`, \$0, zero neural/LLM dependencies; default for CI and offline fallback).
2. **`det_hybrid_rrf@v1`** *(Vector + Rules)*: `pgvector` cosine + FTS RRF + structured compatibility rubric mapped through a calibrated curve (`<15 ms`, \$0).
3. **`fast_llm_edge@v1`** *(Platform Free AI Tier)*: **1 batched JSON-schema call** over up to 25 candidates via Gemini Flash-Lite / Groq / Cloudflare Workers AI; catches negations (*"NO cracked screens"*) and common spec mismatches.
4. **`frontier_bundle@v1`** *(Top-Tier Frontier AI)*: Surgical batch auditing only the **top 8–15 candidates or top 3–5 cycles** on GPT-5 / Claude Sonnet/Opus / Gemini Pro (via OpenRouter or native APIs) with **capped reasoning budgets** (`reasoning_effort: 'low'` / `thinkingBudget: 1024`, ~1.5–2.5 s); detects subtle mount/spec incompatibilities, judges labor-vs-goods value parity, and suggests `bundleAdjustment` items from real `available` inventory.
5. **`client_local_nano@v1`** *(On-Device Browser AI)*: Runs via Chrome Built-in AI (`LanguageModel` with JSON Schema `responseConstraint`) or local Ollama/WebGPU (`0` tokens, `0 ms` server CPU).
6. **`user_byo_oauth@v1`** *(User's Connected Subscription/Key)*: Runs the user's selected frontier or open-weight model directly from the SPA.
7. **`learned_ltr@v1`** *(Trained Feature Combiner)*: Pure-TS logistic weight + monotonic calibration model trained over `match_impressions` + `match_outcomes`.

### 3.2 Execution Modes & Progressive UX
- **Progressive 2-Phase UI**: Always renders instant `<20 ms` baseline results badged `⚡ Instant` or `✨ AI-Verified`; clicking **"✨ AI Deep Match"** streams upgraded frontier/BYO scores and bundle suggestions non-blockingly.
- **Side-by-Side Compare View**: Admin/dev toggle comparing any two strategies on the same query item.
- **Team-Draft Interleaving**: Merges deduplicated cards from Strategy A and Strategy B in live feeds while tracking card ownership—identifying winners in dozens of sessions rather than thousands.
- **Shadow Mode**: Runs candidate strategies asynchronously via `JobRunner` on sampled queries without affecting user UI, feeding automated evaluation.

### 3.3 Zero-Vault Client BYO-AI & Marketplace Trust Boundary
Because `src/client` is a Vite React 19 SPA, user-brought AI connects directly from the browser (**0 ms server CPU**, **zero stored user API keys**):
- **Supported Connections**:
  1. **OpenRouter PKCE OAuth** (*"Sign in with OpenRouter"* — recommended 1-click access to 300+ models including Claude, GPT-5, Gemini Pro, DeepSeek, plus `:free` models).
  2. **OpenAI `"Sign in with ChatGPT"`** (`chatgpt.tokens.use.direct` scope — open `dynamic_agent_client` registration for OSS/self-hosted builds; partner approval for hosted commercial deployments).
  3. **Hugging Face OAuth** (`inference-api` scope — uses HF PRO monthly inference credits).
  4. **Puter.js** (client-side user-pays popup) & **Browser-Only BYO Keys** (OpenAI, Anthropic Console key with direct-browser header, Google AI Studio key, plus optional 20-line stateless non-logging Worker streaming pass-through proxy).
  5. **On-Device AI**: Chrome Built-in Gemini Nano (`LanguageModel`) and Local Ollama (`localhost:11434`).
  - *Policy Guardrail*: Never scrape or proxy consumer `Claude.ai` Pro/Max OAuth login tokens, which violates Anthropic's Terms of Service.
- **Trust Boundary (Anti-Spoofing Rule)**:
  - **Shared global `match_edges`** are written **only** by trusted server strategies so tampered clients cannot emit `{ p_fairness: 0.99 }` on junk items to hijack 3-way cycles.
  - **Client/BYO strategies** write to `user_id`-scoped `user_match_overrides` and power personal reranking, Quick-List extraction, bundle ideation, match rationales, and negotiation chat.

---

## 4. Three-Loop Semi-Automatic Scoring & Learning Engine

1. **Loop A — Offline Golden Gate + Frontier LLM-as-a-Judge** *(Works at 0–100 Users)*:
   - **`tests/golden/` Benchmark Suite**: 40+ curated JSON fixtures covering gift overrides (`>= 0.90`), digital distance bypass, bidirectional blocks, negations, incompatible gear specs, labor-vs-goods parity, 3-way value-drift rejection, and shared project `<= 1` owner deletion. Scored automatically in Vitest on `NDCG@10`, `Cycle Precision`, and `Dealbreaker False-Positive Rate`.
   - **Frontier Judge**: Scheduled/on-demand job blindly samples live `match_impressions`, grades them on a `0..3` rubric (`0 = broken spec/negation`, `1 = unfair value`, `2 = plausible`, `3 = strong swap`), and flags high-disagreement false positives (`strategy >= 0.80` vs `judge = 0`) into an Admin **1-Click Promote to Golden Fixture** queue.
2. **Loop B — Dense Behavioral Reward Funnel + Interleaving**:
   - Captures dense per-impression signals into `match_outcomes`: card expand (`+0.1`), explain/chat (`+0.3`), offer proposed (`+0.7`), **counterparty accepts** (`+1.0`), trade completed (`+1.2`), and 1-tap diagnostic dismiss (`Wrong specs` | `Unfair value` | `Bad logistics` → `-0.6..-1.0` mapped directly to `p_fulfill` / `p_fairness` / `p_logistics`).
3. **Loop C — In-TypeScript Weight & Calibration Fitter + Promotion Gate**:
   - A pure-TS regularized logistic regression + monotonic calibration fitter (`<10 ms`, zero Python infra) fits feature weights (`w_vec`, `w_fts`, `w_fulfill`, `w_fairness`, `w_logistics`, `w_synergy`) from `(raw_features → outcome_reward)` and maps every strategy onto true `P(accept) ∈ [0, 1]`.
   - Optional **Contextual Thompson Sampling** routes default traffic toward top-performing free strategies per query class (`strict` vs `any` vs `cycle`) while keeping ~10–15% exploration.
   - **Semi-Automatic Human Gate**: Every learned weight candidate replays automatically against the Golden Benchmark + historical outcomes, presents exact deltas in the Admin Console, and requires **1-Click Approve** (or auto-promotes strictly when Golden regressions = `0` and reward lift exceeds threshold), with instant 1-click rollback.

---

## 5. Deployment-Agnostic Core, Ports & Repository Layout

### 5.1 Repository Layout (`baterverse2`)
```text
baterverse2/
├── src/
│   ├── core/                # 100% Runtime-Agnostic (Zero cloudflare:* or node:fs imports)
│   │   ├── domain/          # Zod schemas, intent/project guards, atomic N-party trade machine
│   │   ├── matchers/        # MatcherRegistry, Stage 1/2 SQL, scorers, Stage 3B cycle solver
│   │   ├── learning/        # Golden runner, Frontier Judge, interleaver, TS weight/calibrator
│   │   ├── ai/              # Thin fetch adapters (Gemini, OpenRouter, Groq, OpenAI, Anthropic)
│   │   ├── ports.ts         # 4 small host interfaces: Db, RealtimeHub, ObjectStore, JobRunner
│   │   └── app.ts           # createApp(ports): Hono RPC API + Better Auth + <!--OG_TAGS--> injector
│   ├── db/                  # Drizzle pg-core schema, extension bootstrap, seed & migrations
│   ├── adapters/            # Thin (~40-80 line) host entrypoints wiring ports -> createApp(ports)
│   │   ├── local.ts         # PGlite WASM (pgvector+cube+earthdistance) + local disk + in-mem WS
│   │   ├── server.ts        # Node/Bun HTTP + native WS + TCP Postgres + S3/R2 (aws4fetch)
│   │   └── cloudflare.ts    # Worker + Hyperdrive/Neon + Durable Object (WS + SQLite) + R2 + AI
│   └── client/              # Vite + React 19 + TanStack Router/Query + Tailwind v4 + shadcn/ui
│       ├── lib/byo-ai/      # OpenRouter PKCE, ChatGPT OAuth, HF, Puter, Gemini Nano, Ollama
│       └── features/        # Discovery, Quick-List, Match Compare/Cycles, Projects, Chat, Admin
├── tests/
│   ├── golden/              # 40+ v1-parity & adversarial barter benchmark fixtures
│   └── integration/         # Vitest suites running real Postgres SQL + cycles via PGlite
├── Dockerfile               # Single-box VPS container (Bun/Node + Vite build)
├── wrangler.jsonc           # Cloudflare Workers + Assets + Durable Objects + R2 + Hyperdrive
└── SPEC.md
```

### 5.2 Host Port Matrix (`src/core/ports.ts`)

| Port | `local` (Dev & CI, 0-Docker) | `server` (Docker / Bun / Node VPS) | `cloudflare` (Workers Free/Paid) |
| :--- | :--- | :--- | :--- |
| **`Db`** | `@electric-sql/pglite` (`vector`, `cube`, `earthdistance`, `pg_trgm`) | `postgres.js` TCP pool (local or managed Postgres 17) | Neon HTTP / **Hyperdrive** pooled Postgres (`mode = "smart"`) |
| **`RealtimeHub`** | In-memory WS rooms + PGlite `chat_messages` | Native Bun/Node WS + Postgres `chat_messages` (`LISTEN/NOTIFY`) | **Durable Object WebSocket Hibernation + DO SQLite** (batched Postgres archival) |
| **`ObjectStore`** | Local `./.data/uploads` directory | Any S3/R2/B2/MinIO bucket via 4 KB `aws4fetch` | `aws4fetch` S3 *or* streaming `env.BUCKET.put` binding |
| **`JobRunner`** | Microtask / inline runner over `background_jobs` | Interval worker polling `background_jobs` (`FOR UPDATE SKIP LOCKED`) | `ctx.waitUntil()` immediate kick + Cron sweep of `background_jobs` |

---

## 6. Database Schema Summary (Drizzle ORM `pg-core`)

Extensions: `vector`, `cube`, `earthdistance`, `pg_trgm`, `pgcrypto`.

1. **Auth & Users**: Better Auth tables (`user`, `session`, `account`, `verification`) + domain fields on `user` (`bio`, `role`, `privacy`, `rating_avg`, `trades_completed`, `preferences`, `logistics_preferences`, `preferred_matcher_strategy`), plus `user_locations` (`lat`, `lng`, `display_area`, `is_default`).
2. **Catalog**: `items` (discriminated `intent`, `item_kind`, `flexibility`, `condition`, `status`, `category`, `specifications`, `delivery_methods`, `lat`, `lng`, `display_area`, `available_from`, `available_until`, `fixed_date`, `estimated_value_tier`, `linked_offer_id`, `embedding vector(384)`, `desired_embedding vector(384)`, generated `search_tsv`).
3. **Projects**: `projects`, `project_items`, `project_members`.
4. **Matcher Registry & Learning**: `matcher_strategies`, `match_edges` (`strategy_id`, `strategy_version`, `p_fulfill`, `p_logistics`, `p_fairness`, `p_synergy`, `calibrated_score`, `dealbreakers`), `user_match_overrides`, `match_impressions`, `match_outcomes`, `golden_fixtures`.
5. **Trades, Chat & Trust**: `trade_offers` (`status`, `expires_at`), `trade_legs`, `trade_participants` (`accepted_at`, `completed_at`), `chat_threads`, `chat_messages`, `ratings`, `user_blocks`, `moderation_reports`.
6. **Durable Ops**: `background_jobs` (transactional outbox for async embeddings, bidirectional edge materialization, Frontier Judge audits, and weight fitting).

---

## 7. Single-Pass Unified Build Blueprint (No Artificial Phases)

**Why no MVP phases**: Because 100% of domain rules are already known from `Barterverse` v1 and **PGlite** executes real Postgres (`pgvector` + `cube` + `earthdistance` + `pg_trgm` + recursive CTEs) in-process with zero external setup blockers, splitting work into phased milestones only creates throwaway code (such as rewriting 1:1 locks for 3-way consensus or retrofitting `match_impressions` onto a hardcoded scorer). Instead, the entire system is built in **one dependency-ordered pass**:

1. **Foundation & Schema (`src/db/`, `src/core/ports.ts`, `src/adapters/local.ts`)**: Complete Drizzle `pg-core` schema, extension bootstrap (`vector`, `cube`, `earthdistance`, `pg_trgm`), the 4 port contracts, and working PGlite adapter.
2. **Golden Benchmark & Domain Invariants (`tests/golden/`, `src/core/domain/`)**: 40+ v1-parity + adversarial Golden JSON fixtures, discriminated item/linked-want validator, project `<= 1` unique-owner deletion guard, and atomic N-party `SELECT ... FOR UPDATE` trade consensus state machine.
3. **MatcherRegistry, Cycle Solver & 3-Loop Learning (`src/core/matchers/`, `src/core/learning/`)**: All matching strategies (`det_fts_rules`, `det_hybrid_rrf`, `fast_llm_edge`, `frontier_bundle`, `learned_ltr`), write-time bidirectional edge materializer, 2-way/3-way zero-drift cycle solver, Team-Draft Interleaving, Frontier Judge, and in-TS weight/calibration fitter with Golden Replay gate.
4. **Unified Hono RPC API, Auth & All 3 Host Adapters (`src/core/app.ts`, `src/adapters/`)**: Better Auth (`node:crypto` `scryptSync`), typed Hono routes, `<!--OG_TAGS-->` injector, `background_jobs` worker, plus `local`, `server` (Node/Bun/Docker), and `cloudflare` (`wrangler.jsonc` + `TradeRoomDO`) entrypoints.
5. **React 19 SPA & Zero-Vault BYO-AI (`src/client/`)**: Discovery & search, Item creation + inline linked return-wants + `/quick-list`, Match Explorer (progressive instant→AI deep match, strategy compare, 3-way cycle graph view, 1-tap diagnostic dismiss), Connect-Your-AI drawer (OpenRouter PKCE, ChatGPT OAuth, HF, Puter, Chrome Gemini Nano, Ollama, BYO key), Shared Projects, Realtime Trade Rooms + AI Negotiator, and Admin Learning & Moderation Console.
6. **Single Verification Gate**: `vitest` (Golden Benchmark + domain invariants + N-party locking + learning loop against real PGlite), `tsc --noEmit`, production Vite + adapter builds, and E2E swap/cycle smoke verification.
