# BarterVerse v2 — Agent & CI/CD Rules

- **CI/CD only:** Never run `wrangler deploy` or `cf:deploy*` locally, and never push directly to `main`. All staging and production deploys run strictly through [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
- **Feature branches:** Branch from `origin/main` (`feat/*`, `fix/*`, `chore/*`). Use separate `git worktree` folders or subagent `workspace: "share"`/`"branch"` for parallel work so working trees do not collide.
- **Verify before push:** Run `npm.cmd run verify` and `npm.cmd run check:cloudflare` (always use `npm.cmd` / `npx.cmd` in Windows PowerShell). Stage only files owned by your task when unrelated changes exist in `git status`.
- **Automated merge cycle:** Push feature branch → open PR to `main` → arm auto-merge (`gh pr merge --auto --squash`) → confirm the post-merge `main` pipeline (`deploy-staging` + smoke → `deploy-production` + smoke) finishes green. See [`.agents/skills/ship/SKILL.md`](.agents/skills/ship/SKILL.md).
- **Default to shipping (with pause-gates):** Once local verification passes, ship automatically through the PR + auto-merge + staging/production CI/CD cycle without waiting for confirmation. Pause for preview/testing before merging only for: (a) major visual/layout/UX changes that warrant a look first, (b) breaking DB migrations, auth/security, or destructive data changes, (c) ambiguous product trade-offs, or (d) any unresolved test/benchmark/environment anomaly.
- **Secrets:** Never commit `.env`, `.dev.vars`, or raw keys/tokens.
