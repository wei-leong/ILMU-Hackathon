# Bokli 🥦 (簿里) — ILMUcode: Jom Bina Hackathon

> **Live Demo URL:** https://bokli-cloud.weileonghoe.workers.dev

Mobile-first bookkeeping for a Malaysian family food stall / hawker operator, replacing paper ledgers, WhatsApp self-chats, and scattered spreadsheets with one-thumb daily logging, YTL ILMU AI rojak note parsing, and trustworthy monthly closing.

Built for the **ILMUcode: Jom Bina** one-week build challenge (1–7 Dec 2026, YTL AI Labs) by our team as an ILMU-AI-powered, Cloudflare-native edition of our teammate's family food-stall bookkeeping workflow.

---

## Judge Walkthrough (`DEMO_MODE=true`)

No login is required on the live demo URL (`https://bokli-cloud.weileonghoe.workers.dev`):
- **Pre-Seeded Hawker Data:** On first load, Cloudflare D1 (`bokli-db`) auto-seeds 5 days of realistic Malaysian food-stall records for the previous month (Cash & TnG Revenue, Restock/Gas/Transport/Wages/Maintenance Cost Lines, and Rental/Utilities Operating Expenses).
- **Operator vs. Admin Role Switcher:** Use the subtle **`Demo: Operator | Admin`** pill directly below the header bar to switch roles instantaneously (stored in `sessionStorage` and sent via `X-Bokli-Demo-Role`):
  1. **Daily Sheet (`/`):** Log Cash Revenue, TnG Revenue, and one-tap Cost Lines (`+ 进货`, `+ 煤气`, `+RM10/+RM20/+RM50/+RM100` quick chips), toggle `中文 / EN`, save, and reload to verify live D1 persistence. Try the **✨ AI 速记 / Quick Note** bar (`POST /api/ai/parse-entry`, powered by `ILMU-GLM-5.3-Flash` once `ILMU_API_KEY` is attached as a Cloudflare Worker secret).
  2. **Overview (`/dashboard`):** Inspect Month Tiles, Cash vs. TnG split bar, Cost Category SVG donut, and interactive Daily Revenue / Daily Cost trend chart.
  3. **Operating Expenses (`/expenses`):** Add and bulk-delete monthly fixed overheads (`rental`, `utilities`, `wages`, `other`) with reload-safe idempotency.
  4. **Month Close (`/close`):** Close a month as `Operator` with warn-only Reconciliation, verify that locked months block edits at the SQLite trigger layer, then switch the top pill to **`Admin`** to test Admin-only **Reopen Month** with an audit reason.
- **Production Security Preserved:** When `DEMO_MODE` is unset or `"false"`, the Worker enforces strict RS256 Cloudflare Access JWT verification (`Cf-Access-Jwt-Assertion`) and rejects unauthenticated requests with `401`. Origin and `X-Bokli-Api-Generation: cloud-v1` CSRF checks remain active in all modes.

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
Create `workers/.dev.vars` (this file is **git-ignored** so your key is never committed):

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
```powershell
npm run cloud:local -- --demo --port 8787
```
Open **http://127.0.0.1:8787** directly in your browser. Press `Ctrl+C` to stop and clean up the temporary local D1 state.

---

## Deploying & Managing Secrets on Cloudflare

```powershell
# 1. Authenticate Wrangler
npx wrangler login

# 2. Apply migrations to remote D1 (bokli-db)
npx wrangler d1 migrations apply BOKLI_DB --remote --config workers/wrangler.json

# 3. Upload YTL ILMU API key as an encrypted Worker secret (never committed to Git)
npx wrangler secret put ILMU_API_KEY --config workers/wrangler.json

# 4. Build static export and deploy Worker + Static Assets
npm run build; npx wrangler deploy --config workers/wrangler.json
```

---

## Verification & Test Commands

Run each check in PowerShell (using `;` rather than `&&`):

```powershell
npm run typecheck
npm run lint
node scripts/check-migrations.mjs
npm run test:unit
npm run test:d1
npm run test:deploy
npm run build

# End-to-end Playwright browser verification flows (recordings saved in .evidence/)
node scripts/cloud-verify.mjs scripts/cloud-flows/daily-sheet.mjs mom --mobile --no-build
node scripts/cloud-verify.mjs scripts/cloud-flows/expenses.mjs mom --mobile --no-build
node scripts/cloud-verify.mjs scripts/cloud-flows/month-close.mjs mom --mobile --no-build
```
