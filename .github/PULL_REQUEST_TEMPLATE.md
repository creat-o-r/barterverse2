## Summary

- Concise summary of what changed and why.

## Checklist

- [ ] `src/core/` remains runtime-agnostic (zero `node:*` or `cloudflare:*` imports)
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes
- [ ] `npm run build` & `npm run check:cloudflare` pass
- [ ] `npm run test:e2e` passes (if UI or API changed)
