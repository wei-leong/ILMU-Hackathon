# Bokli 🥦 (簿里) — ILMUcode: Jom Bina Hackathon

Mobile-first bookkeeping for a Malaysian family food stall / hawker operator, replacing paper ledgers, WhatsApp self-chats, and scattered spreadsheets with one-thumb daily logging, YTL ILMU AI rojak note parsing, and trustworthy monthly closing.

Built for the **ILMUcode: Jom Bina** hackathon (YTL AI Labs).

> **Live Web App Status:** Deployment pending Cloudflare setup (follow [Deploying Live to Cloudflare Workers](#deploying-live-to-cloudflare-workers) below to publish your `*.workers.dev` URL).

---

## Who This Is For

- **Operator (Stall Runner / Mom):** Logs daily **Cash Revenue**, **TnG Revenue**, and **Daily Costs** (`restock`, `gas`, `transport`, `wages-daily`, `maintenance`, `other`) one-handed under bright stall lighting, uses **AI Quick Note** to turn casual Malay/Manglish/Chinese notes into structured drafts, records monthly **Operating Expenses**, and runs **Month Close**.
- **Admin (Family Reviewer):** Reviews business health on **Overview** (Month Tiles, Cash vs. TnG split, Cost Category donut, daily trend), verifies **Reconciliation** between counted physical funds and **Net Profit**, and is the only role permitted to reopen a locked **Month Close** with an audit reason.

---

## Key Features

- **Integer-Sen MYR Accounting:** All money is stored, transmitted, and calculated as checked `BigInt` integer `sen` (`1 RM = 100 sen`) with zero floating-point rounding drift. All calendar dates/months use `Asia/Kuala_Lumpur` (`UTC+8`).
- **YTL ILMU AI Quick Note (`POST /api/ai/parse-entry`):** Backend-only Cloudflare Worker endpoint calling YTL's OpenAI-compatible API (`https://api.ilmu.ai/v1/chat/completions`, default model `ILMU-GLM-5.3-Flash`) with `ILMU_API_KEY` stored strictly in Worker secrets. Parses casual Malay/Manglish/rojak notes (e.g. *"beli ayam 45 ringgit, ais 8, sales pagi 210, tng 85"*) into a reviewable draft — never auto-writes to D1.
- **Kitchen Ergonomics & Bilingual UI:** Strict glare-resistant light mode, `>= 48px` tap targets, one-tap quick category & `+RM10/+RM20/+RM50/+RM100` chips, and instant `中文 / EN` toggle.
- **Reload-Safe Idempotent Writes:** Two-layer browser save client (`src/lib/cloud-write.ts` + `src/lib/cloud-client.ts`) backed by `localStorage` keys and D1 atomic batch receipts (`cloud_operation_receipts`) — dropped connections, reloads, or Worker restarts never double-count entries.
- **Database-Enforced Month Locks & Audit Trail:** SQLite triggers in `drizzle/0001_locks_and_guards.sql` enforce month locks (`BOKLI_MONTH_LOCKED`), write-guard invariants, and append-only `month_close_events` history at the database level.
- **Opt-In Judge Demo Mode (`DEMO_MODE=true`):** Auto-seeds realistic Malaysian hawker stall data on first request and displays a `Demo: Operator | Admin` switcher pill in the header so judges can test all flows (including Admin-only Month Reopen) without a Cloudflare Access login. Production deployments with `DEMO_MODE` unset remain strictly protected by RS256 Cloudflare Access JWT verification.

---

## Architecture

```text
Browser (Next.js 15 Static Export in out/)
  ├── /           Daily Sheet + AiQuickNoteBar + local-first draftReducer
  ├── /dashboard  Overview (Month Tiles, Cash/TnG Split, Cost Donut, SVG Trend)
  ├── /expenses   Operating Expenses + unconfirmed-save recovery
  └── /close      Month Close, warn-only Reconciliation, Admin Reopen
        │
        │  Same-origin fetch + X-Bokli-Api-Generation + Idempotency-Key + X-Bokli-Actor-Id
        ▼
Cloudflare Worker (workers/index.ts, run_worker_first: ["/api/*"])
  ├── Cloudflare Access RS256 JWT Verification (or opt-in DEMO_MODE=true) (workers/auth.ts)
  ├── GET  /api/health                  Service-token DB liveness check
  ├── GET  /api/cloud-v1/*              Coherent D1 read batches (workers/reads.ts)
  ├── POST/DELETE /api/cloud-v1/*       Single atomic D1 batch + receipt replay (workers/writes.ts)
  └── POST /api/ai/parse-entry          Backend-only YTL ILMU API proxy (workers/ai-parse.ts)
        │                                       │
        ▼                                       ▼
  Cloudflare D1 (SQLite + Triggers)      YTL ILMU API (ILMU-GLM-5.3-Flash)
```

---

## Quick Start (Run Locally in Your Browser)

### Prerequisites
- **Node.js 22** (pinned in `.nvmrc`)
- **Git** (`.gitattributes` enforces LF line endings automatically on Windows 11)

### 1. Install Dependencies
```powershell
npm ci
```

### 2. Add Your YTL ILMU API Key (Local)
Create `workers/.dev.vars` (this file is **git-ignored** so your key is never committed — you can copy `workers/.dev.vars.example`):

```powershell
Copy-Item workers\.dev.vars.example workers\.dev.vars
```

Edit `workers/.dev.vars` and set your real `ILMU_API_KEY`:
```dotenv
ILMU_API_KEY=your-real-ytl-ilmu-api-key
ILMU_API_BASE_URL=https://api.ilmu.ai/v1
ILMU_MODEL=ILMU-GLM-5.3-Flash
```

> **Security rule:** Never put `ILMU_API_KEY` in `workers/wrangler.json`, `.env`, or any `NEXT_PUBLIC_*` variable. The key is only ever read server-side inside the Cloudflare Worker (`workers/ai-parse.ts`).

### 3. Launch in Local Demo Mode (No Cloudflare Account Needed)
Builds `out/`, applies `drizzle/` migrations to an ephemeral local D1 database, enables `DEMO_MODE=true` (auto-seeding realistic hawker data), forwards `ILMU_API_KEY` from `workers/.dev.vars`, and starts `wrangler dev` on `http://127.0.0.1:8787`:

```powershell
npm run cloud:local -- --demo --port 8787
```

Open **http://127.0.0.1:8787** directly in your browser.
- Use the **✨ AI 速记 / Quick Note** bar on the Daily Sheet to test rojak Malay/Manglish parsing (e.g. *"beli ayam 45 ringgit, ais 8, sales pagi 210"*).
- Use the **Demo: Operator | Admin** pill in the top bar to switch roles and test Admin-only Month Reopen on `/close`.
- Press `Ctrl+C` to stop the server and clean up the temporary local D1 state.

*(For automated Playwright runs using synthetic Access JWTs instead of Demo Mode, use `--test-identity`.)*

---

## Deploying Live to Cloudflare Workers (for Hackathon Judging)

Because the app uses Cloudflare Workers + Static Assets (`out/`) + Cloudflare D1, you can deploy a live public `*.workers.dev` URL on Cloudflare's free tier in ~5 minutes:

### 1. Log in to Cloudflare
```powershell
npx wrangler login
```

### 2. Create the Remote D1 Database
```powershell
npx wrangler d1 create bokli-db
```
Copy the `database_id` printed by Wrangler.

### 3. Configure `workers/wrangler.json` for Live Demo Deployment
Add the `d1_databases` binding, enable `workers_dev: true`, and add `DEMO_MODE: "true"` in `vars` inside `workers/wrangler.json`:
```json
{
  "$schema": "../node_modules/wrangler/config-schema.json",
  "name": "bokli-cloud",
  "main": "index.ts",
  "compatibility_date": "2026-03-10",
  "workers_dev": true,
  "preview_urls": false,
  "routes": [],
  "assets": {
    "directory": "../out",
    "run_worker_first": ["/api/*"],
    "not_found_handling": "none"
  },
  "d1_databases": [
    {
      "binding": "BOKLI_DB",
      "database_name": "bokli-db",
      "database_id": "<PASTE-YOUR-DATABASE-ID>",
      "migrations_dir": "../drizzle"
    }
  ],
  "vars": {
    "APP_VERSION": "hackathon-demo",
    "DEMO_MODE": "true",
    "ILMU_API_BASE_URL": "https://api.ilmu.ai/v1",
    "ILMU_MODEL": "ILMU-GLM-5.3-Flash"
  }
}
```
> **Never commit `ILMU_API_KEY` into `workers/wrangler.json`.** Upload it as a secret in step 5 below.

### 4. Apply Remote D1 Migrations
```powershell
npx wrangler d1 migrations apply BOKLI_DB --remote --config workers/wrangler.json
```

### 5. Upload `ILMU_API_KEY` as a Cloudflare Worker Secret
```powershell
npx wrangler secret put ILMU_API_KEY --config workers/wrangler.json
```
Paste your YTL ILMU API key when prompted. *(Alternatively, set it in the Cloudflare Dashboard under **Workers & Pages → `bokli-cloud` → Settings → Variables and Secrets → Add Secret `ILMU_API_KEY`**.)*

### 6. Build and Deploy
```powershell
npm run build; npx wrangler deploy --config workers/wrangler.json
```
Wrangler will print your live URL (`https://bokli-cloud.<your-subdomain>.workers.dev`). On the first visit, `DEMO_MODE=true` automatically seeds realistic Malaysian hawker stall records into D1.

---

## Verification & Test Commands

Run each check in PowerShell (using `;` rather than `&&`):

```powershell
# Static analysis
npm run typecheck
npm run lint

# Migration integrity check
node scripts/check-migrations.mjs

# Unit tests (money, datetime, vocab, save client, UI draft/view helpers)
npm run test:unit

# Real local workerd + D1 foundation, trigger, auth, read/write, recovery, demo-mode, and AI parser tests
npm run test:d1

# Worker bundle isolation, migration checker, and cold workerd restart persistence tests
npm run test:deploy

# Production static export into out/
npm run build

# End-to-end Playwright browser verification flows (recordings saved in .evidence/)
node scripts/cloud-verify.mjs scripts/cloud-flows/daily-sheet.mjs mom --mobile --no-build
node scripts/cloud-verify.mjs scripts/cloud-flows/expenses.mjs mom --mobile --no-build
node scripts/cloud-verify.mjs scripts/cloud-flows/month-close.mjs mom --mobile --no-build
```
