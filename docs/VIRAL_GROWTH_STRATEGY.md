# BarterVerse v2 — Viral Listings, Matches & Trades Strategy Playbook

> **Mission:** Break the barter "double coincidence of wants" cold-start bottleneck by turning every listing, 2-hop chain, gift, and completed trade into a collaborative, self-propagating growth loop—coordinated transparently inside **Open Lab → Growth & Roles**.

---

## 1. The Four Viral Flywheels

### Flywheel 1: Missing-Link 3-Way Cycle Recruitment (`A → B → C → A`)
Generic "invite a friend" links convert poorly. Recruiting the exact trader needed to unlock a live swap converts because it solves an immediate desire.
- **Trigger:** When `Matches & 3-Way Swaps` surfaces a 2-hop chain (`You → Trader B → [?] → You`), share a focused callout in niche Discords, subreddits, or local chats naming what is offered and what missing item/skill closes the triangle.
- **Product Anchor:** `cycle_scout` role in Open Lab + [cycles.ts](../src/core/matchers/cycles.ts).

### Flywheel 2: Atomic Niche Swap Pools (`Shared Projects`)
Instead of spreading thin across "anything anywhere," build density inside one focused **Shared Project Pool** at a time until swaps close daily:
1. **Wave 1 — Indie Builder & Creator Skill-Swap** *(Digital/Service — zero shipping, zero distance cap)*: UX critiques, landing page copy, React/TypeScript reviews, video edits, audio mastering.
2. **Wave 2 — Enthusiast Gear Pools** *(Guitar pedals, mirrorless lenses, studio monitors, mechanical keyboards, board games)*: Communities that already barter manually in forum threads.
3. **Wave 3 — Hyper-Local Campus & Neighborhood Pools** *(Single campus, makerspace, or neighborhood)*: High pickup density + seasonal move-in/out cleanouts.
- **Product Anchor:** `pool_captain` role in Open Lab + [ProjectsView.tsx](../src/client/features/ProjectsView.tsx).

### Flywheel 3: The Gift-It-Forward Trojan Horse (`offer_gift`)
Free listings (`offer_gift`, which receive a `>= 0.90` match priority boost) generate outsized clicks, trust, and social goodwill.
- **Play:** Seed every active pool with genuinely helpful gifts (unused cables, books, templates, 30-minute mentoring sessions, spare accessories).
- **Follow-on Conversion:** Every time a claimant picks up a gift, prompt them to drop one unused item or skill into **1-sentence Quick-List** with a linked return-want.
- **Product Anchor:** `gift_catalyst` role in Open Lab.

### Flywheel 4: Zero-Cash Trade-Up Sprints & Story Receipts
Turn completed trades into visible proof-of-magic content:
- **Zero-Cash Trade-Up Series:** Start with one modest spare item inside a public Shared Pool and trade upward across 2-way and 3-way loops with zero cash, inviting viewers to list items into the pool to become the next hop.
- **48-Hour Swap Sprint:** Run a weekend or campus sprint—participants batch-list 3 items via Quick-List on Friday night, AI runs cycles Saturday morning, and local handoffs happen Sunday.
- **Product Anchor:** `story_chronicler`, `campus_host`, and `community_ambassador` roles in Open Lab.

---

## 2. Claimable Open Lab Roles (`Growth & Roles` Tab)

Contributors can sign in, open **Open Lab & Network → Growth & Roles**, and claim any of six modular roles (`collab_role_claims`) with a chosen `focusArea` (niche, city, or channel), optional linked `shared` Project pool, and optional commitment note:

| Role Key | Role Title | Primary Flywheel | Target Milestone |
| :--- | :--- | :--- | :--- |
| `pool_captain` | **Atomic Swap Pool Captain** | Niche Pool Liquidity | 15+ listings & 5 matches in pool |
| `cycle_scout` | **Missing-Link 3-Way Cycle Scout** | 3-Way Cycle Recruitment | 3+ closed 3-way barter loops |
| `gift_catalyst` | **Gift-It-Forward Catalyst** | Gift-It-Forward Trojan Horse | 10+ gifts claimed → follow-on listings |
| `story_chronicler` | **Trade-Up & Loop Storyteller** | Zero-Cash Trade-Up Content | 3+ published swap/loop stories |
| `campus_host` | **48-Hour Swap Sprint Host** | Hyper-Local Swap Sprint | 20+ traders in a 48h sprint |
| `community_ambassador` | **Community & Peer Node Connector** | Federated Community Bridge | 2+ partner communities or active peers |

Multiple contributors can claim the same role for different communities or niches (enforced as one active/completed claim per `(role_key, user_id)`), update their milestone status to `completed`, or release their claim anytime.

---

## 3. 48-Hour Swap Sprint Runbook

1. **T-72h (Pool Setup):** A `pool_captain` or `campus_host` creates a `shared` Project pool and seeds 10+ listings (at least 3 `offer_gift` items + `offer_trade` items with linked return-wants).
2. **Friday Evening (Batch Quick-List):** Participants drop 3 items/skills each in one sentence via Quick-List (`"Offering X, Y; looking for Z; gifting W"`) and add them to the pool.
3. **Saturday Morning (Cycle Discovery):** `cycle_scout` contributors review Matches & 3-Way Swaps, share Missing-Link invite blurbs to fill any 2-hop gaps, and nudge participants to propose trades.
4. **Sunday (Handoff & Recap):** Participants coordinate in Trade Chat, confirm atomic consensus + completion, and a `story_chronicler` shares the zero-cash swap recap and invites the next sprint wave.

---

## 4. North-Star Health Metrics (Live in Open Lab)

Open Lab's `Growth & Roles` pulse strip tracks real-time node liquidity from `/api/collab/summary`:
- **Available Listings & Gifts** (`availableItems`, `giftItems`)
- **Linked Return-Wants** (`linkedWants` — prevents offer-only cycle starvation)
- **Shared Swap Pools** (`sharedPools`)
- **Active / Completed Trades** (`activeOrCompletedTrades`)
- **Claimed Growth Roles & Open Roles** (`activeRoleClaims`, `openRoleTypes`)

For operational protocol and peer-node endpoints, see [DECENTRALIZED_NETWORK.md](./DECENTRALIZED_NETWORK.md).
