# Bokli 🥦 (簿里) — ILMUcode: Jom Bina Hackathon

Mobile-first bookkeeping for a Malaysian family food stall / hawker operator, replacing paper ledgers, WhatsApp self-chats, and scattered spreadsheets with one-thumb daily logging, YTL ILMU AI rojak note parsing, and trustworthy monthly closing.

Built for the **ILMUcode: Jom Bina** hackathon (YTL AI Labs).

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
  ├── Cloudflare Access RS256 JWT Verification + D1 user_emails mapping (workers/auth.ts)
  ├── GET  /api/health                  Service-token DB liveness check
  ├── GET  /api/cloud-v1/*              Coherent D1 read batches (workers/reads.ts)
  ├── POST/DELETE /api/cloud-v1/*       Single atomic D1 batch + receipt replay (workers/writes.ts)
  └── POST /api/ai/parse-entry          Backend-only YTL ILMU API proxy (workers/ai-parse.ts)
        │                                       │
        ▼                                       ▼
  Cloudflare D1 (SQLite + Triggers)      YTL ILMU API (ILMU-GLM-5.3-Flash)
```

---

## Local Setup (Windows 11 / macOS / Linux)

### Prerequisites
- **Node.js 22** (pinned in `.nvmrc`)
- **Git** with LF line endings preserved (`.gitattributes` enforces LF automatically)

### 1. Install Dependencies
```powershell
npm ci
```

### 2. Run Locally Without a Cloudflare Account (`--test-identity`)
Starts a fresh local D1 database in an ephemeral temp directory, applies `drizzle/` migrations, seeds synthetic last-month stall data, builds `out/`, and runs `wrangler dev` on `127.0.0.1:8787`:
```powershell
npm run cloud:local -- --test-identity --port 8787
```
Press `Ctrl+C` to stop the server and clean up the local process tree and temp D1 directory cleanly on Windows 11.

### 3. Enable YTL ILMU AI Quick Note Locally (Optional)
Copy `workers/.dev.vars.example` to `workers/.dev.vars` (git-ignored) and set your YTL ILMU API key:
```dotenv
ILMU_API_KEY=your-ytl-ilmu-api-key
ILMU_API_BASE_URL=https://api.ilmu.ai/v1
ILMU_MODEL=ILMU-GLM-5.3-Flash
```
`scripts/cloud-local.mjs --test-identity` automatically forwards `ILMU_API_KEY` from `process.env` or `workers/.dev.vars` to the local Worker (never exposed to the browser).

For real Cloudflare Access local testing (behind a Cloudflare Tunnel), fill in all `ACCESS_*` variables in `workers/.dev.vars` and run:
```powershell
npm run cloud:local -- --port 8787 --public-origin https://your-tunnel-host.example
```

---

## Verification & Test Commands

Run each check cleanly in PowerShell (using `;` rather than `&&`):

```powershell
# Static analysis
npm run typecheck
npm run lint

# Migration integrity check
node scripts/check-migrations.mjs

# Unit tests (money, datetime, vocab, save client, UI draft/view helpers)
npm run test:unit

# Real local workerd + D1 foundation, trigger, auth, read/write, recovery, and AI parser tests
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
