# BarterVerse v2 Deployments & CI/CD

[![CI](https://github.com/creat-o-r/barterverse2/actions/workflows/ci.yml/badge.svg)](https://github.com/creat-o-r/barterverse2/actions/workflows/ci.yml)

## Live Environments

Each Cloudflare Worker deployment injects `GIT_SHA` at deploy time and exposes it via `/api/health` (`gitSha`).

| Environment | URL | Health Endpoint | Notes |
| --- | --- | --- | --- |
| `production` | https://barterverse2.tlayenplatform.workers.dev | https://barterverse2.tlayenplatform.workers.dev/api/health | Reports live `gitSha`, `environment`, `aiProvider`, auth flags |
| `staging` | https://barterverse2-staging.tlayenplatform.workers.dev | https://barterverse2-staging.tlayenplatform.workers.dev/api/health | Reports live `gitSha`, `environment`, `aiProvider`, auto-seeded demo data |

## GitHub Links

- **Branches:** https://github.com/creat-o-r/barterverse2/branches
- **Pull Requests:** https://github.com/creat-o-r/barterverse2/pulls
- **Actions:** https://github.com/creat-o-r/barterverse2/actions
- **Deployments:** https://github.com/creat-o-r/barterverse2/deployments

## Automated Delivery Pipeline

All deployments run exclusively through [`.github/workflows/ci.yml`](../.github/workflows/ci.yml):

```text
feat/* (or fix/*, chore/*)
  └─▶ Pull Request to main
        ├─▶ Fast Gate (typecheck, vitest, vite build)
        ├─▶ Postgres 17 + Server Adapter + Playwright E2E
        └─▶ Verify Docker & Cloudflare Worker Builds
              └─▶ Squash auto-merge into main
                    └─▶ deploy-staging + npm run smoke
                          └─▶ deploy-production + npm run smoke
```

## Live Pipeline & Deployment Dashboards

Run the on-demand CLI dashboard or launch the auto-refreshing local Web Control Tower from the repository root:

```powershell
# Live auto-refreshing Web Control Tower (http://127.0.0.1:4321)
npm.cmd run pipe:ui

# Human-readable terminal dashboard (Windows PowerShell)
npm.cmd run pipe:status

# Machine-readable JSON output
npm.cmd run pipe:status -- --json
```
