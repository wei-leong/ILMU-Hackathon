/**
 * Foundation D1 tests: apply both drizzle migrations, then verify tables,
 * CHECK constraints, unique/partial indexes, and the guard seed row.
 */

import { assert, expect, test } from "vitest";
import { env } from "cloudflare:test";
import { MIGRATIONS } from "../generated/migrations";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    BOKLI_DB: D1Database;
  }
}

function migrationStatements(tag: string): string[] {
  const sql = MIGRATIONS[tag] ?? "";
  return sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function applyMigrations(db: D1Database): Promise<void> {
  for (const tag of ["0000_init_schema", "0001_locks_and_guards"]) {
    for (const statement of migrationStatements(tag)) {
      await db.prepare(statement).run();
    }
  }
}

test("migrations apply cleanly and all nine tables exist", async () => {
  await applyMigrations(env.BOKLI_DB);
  const result = await env.BOKLI_DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  ).all<{ name: string }>();
  const tables = result.results.map((row) => row.name);
  for (const table of [
    "users",
    "user_emails",
    "daily_sheets",
    "cost_lines",
    "operating_expenses",
    "month_closes",
    "month_close_events",
    "cloud_write_guard",
    "cloud_operation_receipts",
  ]) {
    assert.ok(tables.includes(table), `missing table: ${table}`);
  }
});

test("guard singleton row is seeded with maintenance off", async () => {
  await applyMigrations(env.BOKLI_DB);
  const row = await env.BOKLI_DB.prepare("SELECT id, maintenance, check_code FROM cloud_write_guard").first<
    { id: number; maintenance: number; check_code: string | null }
  >();
  expect(row).toEqual({ id: 1, maintenance: 0, check_code: null });
});

test("CHECK constraints reject invalid role and category values", async () => {
  await applyMigrations(env.BOKLI_DB);
  await env.BOKLI_DB.prepare(
    "INSERT INTO users (username, password_hash, role) VALUES ('a', 'x', 'Operator')",
  ).run();
  await expect(
    env.BOKLI_DB.prepare("INSERT INTO users (username, password_hash, role) VALUES ('b', 'x', 'Root')").run(),
  ).rejects.toThrow();

  const sheet = await env.BOKLI_DB.prepare(
    "INSERT INTO daily_sheets (date, cash_sen, tng_sen) VALUES ('2026-12-06', 100, 50)",
  ).run();
  const sheetId = (await env.BOKLI_DB.prepare("SELECT id FROM daily_sheets").first<{ id: number }>())!.id;
  assert.ok(sheet.success);
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category) VALUES (?, 100, 'rental')",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow();
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category) VALUES (?, 0, 'gas')",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow();
});

test("'other' requires a non-blank note via CHECK constraint", async () => {
  await applyMigrations(env.BOKLI_DB);
  await env.BOKLI_DB.prepare(
    "INSERT INTO users (username, password_hash, role) VALUES ('a', 'x', 'Operator')",
  ).run();
  await env.BOKLI_DB.prepare(
    "INSERT INTO daily_sheets (date, cash_sen, tng_sen) VALUES ('2026-12-06', 100, 50)",
  ).run();
  const sheetId = (await env.BOKLI_DB.prepare("SELECT id FROM daily_sheets").first<{ id: number }>())!.id;
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note) VALUES (?, 100, 'other', NULL)",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow();
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note) VALUES (?, 100, 'other', '   ')",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow();
  const ok = await env.BOKLI_DB.prepare(
    "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note) VALUES (?, 100, 'other', 'baiki kipas')",
  )
    .bind(sheetId)
    .run();
  assert.ok(ok.success);
});

test("partial unique indexes merge duplicate (sheet, category, note) rows", async () => {
  await applyMigrations(env.BOKLI_DB);
  await env.BOKLI_DB.prepare(
    "INSERT INTO users (username, password_hash, role) VALUES ('a', 'x', 'Operator')",
  ).run();
  await env.BOKLI_DB.prepare(
    "INSERT INTO daily_sheets (date, cash_sen, tng_sen) VALUES ('2026-12-06', 100, 50)",
  ).run();
  const sheetId = (await env.BOKLI_DB.prepare("SELECT id FROM daily_sheets").first<{ id: number }>())!.id;
  await env.BOKLI_DB.prepare(
    "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note) VALUES (?, 100, 'restock', 'ayam')",
  )
    .bind(sheetId)
    .run();
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category, note) VALUES (?, 200, 'restock', 'ayam')",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow();
  // A null-note line and a note line with the same category coexist.
  const ok = await env.BOKLI_DB.prepare(
    "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category) VALUES (?, 50, 'gas')",
  )
    .bind(sheetId)
    .run();
  assert.ok(ok.success);
});

test("user_emails CHECK normalizes and validates email shape", async () => {
  await applyMigrations(env.BOKLI_DB);
  await env.BOKLI_DB.prepare(
    "INSERT INTO users (username, password_hash, role) VALUES ('a', 'x', 'Operator')",
  ).run();
  const userId = (await env.BOKLI_DB.prepare("SELECT id FROM users").first<{ id: number }>())!.id;
  await expect(
    env.BOKLI_DB.prepare("INSERT INTO user_emails (email, user_id) VALUES ('Mom@Example.com', ?)")
      .bind(userId)
      .run(),
  ).rejects.toThrow(); // must be pre-normalized lowercase
  await expect(
    env.BOKLI_DB.prepare("INSERT INTO user_emails (email, user_id) VALUES ('nope', ?)")
      .bind(userId)
      .run(),
  ).rejects.toThrow();
  const ok = await env.BOKLI_DB.prepare("INSERT INTO user_emails (email, user_id) VALUES ('mom@example.com', ?)")
    .bind(userId)
    .run();
  assert.ok(ok.success);
});
