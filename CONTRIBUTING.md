# Contributing to BarterVerse v2

Keep contributions **simple, concise, and runtime-agnostic**.

## 1. Collaborative Design (RFCs)

- Propose ideas in the in-app **Co-Design** drawer or via the **Design RFC** GitHub issue template.
- Keep `src/core/` 100% WinterCG runtime-agnostic (no `node:*` or `cloudflare:*` imports). Host specifics belong in `src/adapters/`.
- Prefer additive, reversible schema and UI changes that keep the core barter UX clean.

## 2. Collaborative Testing

- Add regression cases to `tests/golden/fixtures.ts` or suggest edge cases in the **Test Lab** tab.
- Enable **Optional QA Mode** in **Test Lab** while browsing Matches to capture real match pairs with 1 click.

## 3. Development Checklist

Before opening a pull request:

1. `npm run typecheck`
2. `npm test`
3. `npm run build`
4. `npm run check:cloudflare` (ensures `src/adapters/cloudflare.ts` and `src/core/` bundle cleanly for Workers)
5. `npm run test:e2e`
