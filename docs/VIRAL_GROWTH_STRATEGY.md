# BarterVerse v2 — Community Swaps & Outreach Guide

> **Goal:** Make barter trading easy to start in any group or neighborhood by pairing focused Shared Pools, 3-way match help, and Gift It Forward listings with clear volunteer roles in **Open Lab → Community Roles**.

---

## 1. Four Practical Ways Trades Take Off

### 1. Focused Shared Pools (`Shared Projects`)
Instead of spreading listings thinly across every category at once, gather enough items and skills inside one **Shared Project Pool** around a single topic or area:
1. **Skills & Digital Help** *(Zero shipping or distance limits)*: UX feedback, copywriting, code reviews, video editing, audio mixing.
2. **Hobby & Gear Groups** *(Camera lenses, guitar pedals, studio monitors, mechanical keyboards, board games)*: Groups where members already swap gear informally.
3. **Neighborhood & Campus Pools** *(One neighborhood, campus, or makerspace)*: Easy in-person handoffs and seasonal cleanouts.
- **Related Role:** `Pool Organizer` (`pool_captain`) + [ProjectsView.tsx](../src/client/features/ProjectsView.tsx).

### 2. Completing 2-of-3 Trade Chains (`A → B → C → A`)
When **Matches & 3-Way Swaps** shows a 2-person chain (`You → Trader B → [?] → You`), only one more item or skill is missing to complete the triangle. Sharing that open chain in a relevant club, chat, or forum gives someone with the missing item a direct reason to join and trade.
- **Related Role:** `3-Way Match Helper` (`cycle_scout`) + [cycles.ts](../src/core/matchers/cycles.ts).

### 3. Gift It Forward (`offer_gift`)
Free listings (`offer_gift`, which receive a `>= 0.90` match priority boost) help newcomers experience a smooth first exchange and build community trust.
- **Approach:** List a few genuinely useful free items or short help sessions in an active pool, and remind recipients they can post one spare item or skill in a single sentence with **Quick-List**.
- **Related Role:** `Gift Host` (`gift_catalyst`).

### 4. Local Meetups & Honest Trade Recaps
- **Weekend Local Swaps:** Pick a weekend and a public meetup spot, ask neighbors or club members to list a few items by Friday, review matches Saturday, and trade in person Sunday.
- **Completed Swap Recaps:** With participants' permission, share brief recaps of multi-person trades so others can see how non-cash swaps work in practice.
- **Related Roles:** `Local Swap Host` (`campus_host`), `Swap Story Writer` (`story_chronicler`), and `Community Connector` (`community_ambassador`).

---

## 2. Claimable Community Roles (`Open Lab → Community Roles`)

Any signed-in member can open **Open Lab & Network → Community Roles** and claim a role (`collab_role_claims`) with a specific group, topic, or neighborhood (`focusArea`), an optional linked `shared` Project pool, and an optional note:

| Role Key | Role Title | Focus Area | Goal |
| :--- | :--- | :--- | :--- |
| `pool_captain` | **Pool Organizer** | Shared Pools | 15+ listings & 5 swaps in a pool |
| `cycle_scout` | **3-Way Match Helper** | 3-Way Swaps | Help complete 3 three-way swaps |
| `gift_catalyst` | **Gift Host** | Gift It Forward | 10 gifts shared with the community |
| `story_chronicler` | **Swap Story Writer** | Completed Swaps | 3 completed swap recaps shared |
| `campus_host` | **Local Swap Host** | Local Meetups | 20 neighbors or members participating |
| `community_ambassador` | **Community Connector** | Partner Groups | 2 partner groups or connected hubs |

Multiple volunteers can claim the same role for different topics or neighborhoods (one claim per `(role_key, user_id)`), mark their goal `completed`, or leave the role anytime.

---

## 3. Weekend Local Swap Checklist

1. **Ahead of Time (Pool Setup):** A `Pool Organizer` or `Local Swap Host` creates a `shared` Project pool and seeds 10+ listings (including a couple of `offer_gift` items and `offer_trade` items with clear return-wants).
2. **Friday Evening (Listing):** Participants add 2–3 items or skills via Quick-List (`"Offering X, Y; looking for Z; gifting W"`) and attach them to the shared pool.
3. **Saturday (Matching):** A `3-Way Match Helper` checks Matches & 3-Way Swaps, posts any near-complete chains to the group chat, and helps members send proposals.
4. **Sunday (Handoff & Recap):** Members coordinate in Trade Chat, confirm trades in person, and a `Swap Story Writer` shares a short recap with a link for next time.

---

## 4. Live Pool Activity Counts

The **Community Roles** summary strip reads real-time counts from `/api/collab/summary`:
- **Listings & Gifts** (`availableItems`, `giftItems`)
- **Shared Pools & Linked Wants** (`sharedPools`, `linkedWants`)
- **Active & Done Swaps** (`activeOrCompletedTrades`)
- **Claimed & Open Roles** (`activeRoleClaims`, `openRoleTypes`)

For community hub connection endpoints, see [DECENTRALIZED_NETWORK.md](./DECENTRALIZED_NETWORK.md).
