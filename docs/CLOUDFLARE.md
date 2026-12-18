# Cloudflare Workers + Neon Deployment Guide

BarterVerse v2 is configured in [`wrangler.jsonc`](../wrangler.jsonc) with two environments:
- **Production (`barterverse2`)** — `https://barterverse2.tlayenplatform.workers.dev`
  - R2 bucket `barterverse-uploads`, Durable Object `TradeRoomDO`, Workers AI `AI`, Smart Placement, Observability, and 15-minute cron (`*/15 * * * *`).
- **Staging (`barterverse2-staging`)** — `https://barterverse2-staging.tlayenplatform.workers.dev`
  - R2 bucket `barterverse-uploads-staging` and isolated staging secrets/database.

Static assets (`dist/client`) are served from Cloudflare's edge cache, while `run_worker_first: ["/api/*", "/ws/*", "/items/*"]` ensures API requests, WebSocket upgrades (`/ws/trades/:id`), and OpenGraph HTML injection (`/items/:id`) always invoke the Worker.

---

## Already Provisioned in Cloudflare
- **Account ID:** `b6d72597833f76dbf4ad1c107f193145`
- **`workers.dev` Subdomain:** `tlayenplatform`
- **R2 Buckets:** `barterverse-uploads`, `barterverse-uploads-staging`, `barterverse-uploads-preview`
- **`BETTER_AUTH_URL` Vars:** configured in `wrangler.jsonc` for both production and staging

---

## 1. Provision Neon Postgres
1. Create a **Neon** project (Postgres 16/17) with a `main` branch (production) and a `staging` branch (staging).
2. Copy each branch's **pooled** `DATABASE_URL` (`postgres://...?sslmode=require`).
3. On first request, [`src/db/bootstrap.ts`](../src/db/bootstrap.ts) automatically enables `vector`, `cube`, `earthdistance`, and `pg_trgm` and creates all tables and indexes.

*(Optional)* If you add a Cloudflare Hyperdrive binding later, uncomment `hyperdrive` in `wrangler.jsonc`. Note that [`src/adapters/cloudflare.ts`](../src/adapters/cloudflare.ts) currently uses `@neondatabase/serverless` `Pool`.

## 2. One-Command Worker Deploy & Secrets Bootstrap
> On Windows PowerShell, use `npx.cmd` / `npm.cmd` if script execution policy blocks `.ps1` wrappers.

Log in once with Wrangler, then run `cf:setup` (it builds `dist/client`, deploys the Worker, auto-generates a 64-char `BETTER_AUTH_SECRET` if unset, uploads `DATABASE_URL` & `BETTER_AUTH_SECRET`, and runs `scripts/smoke.mjs`):

```bash
npx wrangler login

# Staging
npm run cf:setup -- --env staging

# Production
npm run cf:setup -- --env production
```

Optional secrets (only if needed):
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `R2_PUBLIC_URL` (defaults to Worker-proxied `/api/uploads/:key` if unset)
- `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`

## 3. Day-to-Day Commands
```bash
# Local Worker dev (copy .dev.vars.example -> .dev.vars first)
npm run build
npm run cf:dev

# Redeploy & smoke-test staging or production
npm run cf:deploy:staging
SMOKE_BASE_URL=https://barterverse2-staging.tlayenplatform.workers.dev npm run smoke

npm run cf:deploy
SMOKE_BASE_URL=https://barterverse2.tlayenplatform.workers.dev npm run smoke

# Stream live Worker logs
npm run cf:tail:staging
npm run cf:tail
```

## 4. Gated GitHub Actions CI/CD Pipeline
All staging and production deployments are gated inside [`.github/workflows/ci.yml`](../.github/workflows/ci.yml):
- **`fast-gate`**, **`postgres-e2e`**, and **`verify-deploy-targets`** must all pass before any deploy runs.
- **`deploy-staging`** runs only after all 3 CI jobs pass (on `staging` or `main`), and enforces `npm run smoke` against staging.
- **`deploy-production`** runs only after `deploy-staging` succeeds on `main`.
- **Branch protections:** `main` requires a PR + all 3 CI checks (`enforce_admins: true`), `staging` requires all 3 CI checks, and GitHub `staging`/`production` Environments restrict deployments to their allowed branches.
- *(Optional)* To also prevent accidental local direct deploys from your workstation, run `npx.cmd wrangler logout`.

Repository & Environment configuration:
- **Secrets:**
  - `CLOUDFLARE_API_TOKEN`
  - `CLOUDFLARE_ACCOUNT_ID`: `b6d72597833f76dbf4ad1c107f193145`
- **Variables:**
  - `CLOUDFLARE_DEPLOY_ENABLED=true`
  - `DEPLOY_URL`:
    - `staging` environment: `https://barterverse2-staging.tlayenplatform.workers.dev`
    - `production` environment: `https://barterverse2.tlayenplatform.workers.dev`

## 5. Google OAuth Setup
When `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are configured, `/api/health` reports `googleOAuthEnabled: true` and the sign-in modal automatically displays a **Continue with Google** button.

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID** (Web application):
   - **Authorized JavaScript origins:**
     - `https://barterverse2.tlayenplatform.workers.dev`
     - `https://barterverse2-staging.tlayenplatform.workers.dev`
     - `http://localhost:5173`
   - **Authorized redirect URIs:**
     - `https://barterverse2.tlayenplatform.workers.dev/api/auth/callback/google`
     - `https://barterverse2-staging.tlayenplatform.workers.dev/api/auth/callback/google`
     - `http://localhost:5173/api/auth/callback/google`
2. Push both secrets to staging and production Workers in one command:
   ```powershell
   npm.cmd run cf:google-oauth
   ```

## 6. PWA Web Push (VAPID) Setup
When `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are configured, `/api/health` reports `webPushConfigured: true` and users can subscribe devices for background Web Push alerts.

1. Generate and upload a P-256 VAPID key pair to both staging and production Workers in one command:
   ```powershell
   npm.cmd run cf:vapid
   ```
   Optional flags:
   - `-- --env staging` or `-- --env production` to target a single environment
   - `-- --subject mailto:you@example.com` to customize the VAPID contact subject
   - `-- --dry-run` to preview the generated public key and target environments without uploading secrets
2. To generate keys only for local `.env` or `.dev.vars`, run:
   ```powershell
   npm.cmd run pwa:vapid
   ```
