/**
 * Month-lock, immutability, and write-guard trigger tests over a migrated D1.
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

async function setup(): Promise<void> {
  for (const tag of ["0000_init_schema", "0001_locks_and_guards"]) {
    for (const statement of migrationStatements(tag)) {
      await env.BOKLI_DB.prepare(statement).run();
    }
  }
  await env.BOKLI_DB.prepare(
    "INSERT INTO users (username, password_hash, role) VALUES ('mom', 'x', 'Operator'), ('katte', 'x', 'Admin')",
  ).run();
}

async function insertSheet(date: string, cash = 100, tng = 50): Promise<number> {
  await env.BOKLI_DB.prepare("INSERT INTO daily_sheets (date, cash_sen, tng_sen) VALUES (?, ?, ?)")
    .bind(date, cash, tng)
    .run();
  const row = await env.BOKLI_DB.prepare("SELECT id FROM daily_sheets WHERE date = ?")
    .bind(date)
    .first<{ id: number }>();
  return row!.id;
}

test("month close locks daily sheets, cost lines, and operating expenses", async () => {
  await setup();
  const sheetId = await insertSheet("2026-11-05");
  await env.BOKLI_DB.prepare(
    "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category) VALUES (?, 500, 'gas')",
  )
    .bind(sheetId)
    .run();
  await env.BOKLI_DB.prepare(
    "INSERT INTO operating_expenses (month, type, amount_sen) VALUES ('2026-11', 'rental', 80000)",
  ).run();

  await env.BOKLI_DB.prepare(
    `INSERT INTO month_closes (month, revenue_sen, daily_cost_sen, gross_sen, operating_sen, net_sen)
     VALUES ('2026-11', 150, 500, -350, 80000, -80350)`,
  ).run();

  await expect(env.BOKLI_DB.prepare("INSERT INTO daily_sheets (date) VALUES ('2026-11-20')").run()).rejects.toThrow(
    /BOKLI_MONTH_LOCKED/,
  );
  await expect(
    env.BOKLI_DB.prepare("UPDATE daily_sheets SET cash_sen = 999 WHERE id = ?").bind(sheetId).run(),
  ).rejects.toThrow(/BOKLI_MONTH_LOCKED/);
  await expect(
    env.BOKLI_DB.prepare("DELETE FROM daily_sheets WHERE id = ?").bind(sheetId).run(),
  ).rejects.toThrow(/BOKLI_MONTH_LOCKED/);
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO cost_lines (daily_sheet_id, amount_sen, category) VALUES (?, 100, 'gas')",
    )
      .bind(sheetId)
      .run(),
  ).rejects.toThrow(/BOKLI_MONTH_LOCKED/);
  await expect(
    env.BOKLI_DB.prepare(
      "INSERT INTO operating_expenses (month, type, amount_sen) VALUES ('2026-11', 'utilities', 100)",
    ).run(),
  ).rejects.toThrow(/BOKLI_MONTH_LOCKED/);
});

test("reopen unlocks the month for edits again", async () => {
  await setup();
  const sheetId = await insertSheet("2026-11-05");
  await env.BOKLI_DB.prepare(
    `INSERT INTO month_closes (month, revenue_sen, daily_cost_sen, gross_sen, operating_sen, net_sen)
     VALUES ('2026-11', 150, 0, 150, 0, 150)`,
  ).run();
  await env.BOKLI_DB.prepare("UPDATE month_closes SET reopened_at = '2026-12-01 10:00:00' WHERE month = '2026-11'").run();

  const ok = await env.BOKLI_DB.prepare("UPDATE daily_sheets SET cash_sen = 200 WHERE id = ?")
    .bind(sheetId)
    .run();
  assert.ok(ok.success);
  const okInsert = await env.BOKLI_DB.prepare("INSERT INTO daily_sheets (date) VALUES ('2026-11-20')").run();
  assert.ok(okInsert.success);
});

test("empty-string reopened_at is rejected by the trigger", async () => {
  await setup();
  await env.BOKLI_DB.prepare(
    `INSERT INTO month_closes (month, revenue_sen, daily_cost_sen, gross_sen, operating_sen, net_sen)
     VALUES ('2026-11', 0, 0, 0, 0, 0)`,
  ).run();
  await expect(
    env.BOKLI_DB.prepare("UPDATE month_closes SET reopened_at = '' WHERE month = '2026-11'").run(),
  ).rejects.toThrow(/BOKLI_EMPTY_REOPENED_AT/);
});

test("month_close_events audit rows are immutable", async () => {
  await setup();
  await env.BOKLI_DB.prepare(
    `INSERT INTO month_close_events (month, action, at, snapshot, actor_user_id, actor_role)
     VALUES ('2026-11', 'close', '2026-11-30 10:00:00', '{}', 1, 'Admin')`,
  ).run();
  const eventId = (
    await env.BOKLI_DB.prepare("SELECT id FROM month_close_events").first<{ id: number }>()
  )!.id;
  await expect(
    env.BOKLI_DB.prepare("UPDATE month_close_events SET reason = 'tamper' WHERE id = ?")
      .bind(eventId)
      .run(),
  ).rejects.toThrow(/BOKLI_AUDIT_IMMUTABLE/);
  await expect(
    env.BOKLI_DB.prepare("DELETE FROM month_close_events WHERE id = ?").bind(eventId).run(),
  ).rejects.toThrow(/BOKLI_AUDIT_IMMUTABLE/);
});

test("month_closes rows cannot be deleted or re-keyed", async () => {
  await setup();
  await env.BOKLI_DB.prepare(
    `INSERT INTO month_closes (month, revenue_sen, daily_cost_sen, gross_sen, operating_sen, net_sen)
     VALUES ('2026-11', 0, 0, 0, 0, 0)`,
  ).run();
  await expect(
    env.BOKLI_DB.prepare("DELETE FROM month_closes WHERE month = '2026-11'").run(),
  ).rejects.toThrow(/BOKLI_CLOSE_STATE_IMMUTABLE/);
  await expect(
    env.BOKLI_DB.prepare("UPDATE month_closes SET month = '2026-10' WHERE month = '2026-11'").run(),
  ).rejects.toThrow(/BOKLI_CLOSE_STATE_IMMUTABLE/);
});

test("guard check_code raises the exact stored code", async () => {
  await setup();
  await expect(
    env.BOKLI_DB.prepare("UPDATE cloud_write_guard SET check_code = 'BOKLI_MONTH_LOCKED' WHERE id = 1").run(),
  ).rejects.toThrow(/BOKLI_MONTH_LOCKED/);
  await expect(
    env.BOKLI_DB.prepare("UPDATE cloud_write_guard SET check_code = 'SOMETHING_ELSE' WHERE id = 1").run(),
  ).rejects.toThrow(/BOKLI_INVALID_CHECK_CODE/);
  // Clearing back to NULL is allowed.
  const ok = await env.BOKLI_DB.prepare("UPDATE cloud_write_guard SET check_code = NULL WHERE id = 1").run();
  assert.ok(ok.success);
});

test("guard row cannot be deleted or replaced", async () => {
  await setup();
  await expect(env.BOKLI_DB.prepare("DELETE FROM cloud_write_guard WHERE id = 1").run()).rejects.toThrow(
    /BOKLI_GUARD_IMMUTABLE/,
  );
  await expect(
    env.BOKLI_DB.prepare("INSERT INTO cloud_write_guard (id) VALUES (1)").run(),
  ).rejects.toThrow(/BOKLI_GUARD_IMMUTABLE/);
});

test("receipt insert is gated on maintenance off and immutable once resolved", async () => {
  await setup();
  const payload = JSON.stringify({ a: 1 });
  const insert = env.BOKLI_DB.prepare(
    `INSERT INTO cloud_operation_receipts (actor_user_id, operation, operation_id, payload, attempt_token)
     VALUES (1, 'sheet.save', 'key-1', ?, 'tok-1')`,
  ).bind(payload);
  await insert.run();

  // Mutating identity/payload of a pending receipt is rejected.
  await expect(
    env.BOKLI_DB.prepare("UPDATE cloud_operation_receipts SET payload = '{\"b\":2}' WHERE operation_id = 'key-1'").run(),
  ).rejects.toThrow(/BOKLI_RECEIPT_IMMUTABLE/);
  await expect(
    env.BOKLI_DB.prepare("DELETE FROM cloud_operation_receipts WHERE operation_id = 'key-1'").run(),
  ).rejects.toThrow(/BOKLI_RECEIPT_IMMUTABLE/);

  // status+result update is allowed and then frozen.
  const resolve = await env.BOKLI_DB.prepare(
    "UPDATE cloud_operation_receipts SET status = 201, result = '{\"ok\":true}' WHERE operation_id = 'key-1'",
  ).run();
  assert.ok(resolve.success);
  await expect(
    env.BOKLI_DB.prepare("UPDATE cloud_operation_receipts SET status = 200 WHERE operation_id = 'key-1'").run(),
  ).rejects.toThrow(/BOKLI_RECEIPT_IMMUTABLE/);
});

test("maintenance mode blocks receipt inserts", async () => {
  await setup();
  await env.BOKLI_DB.prepare("UPDATE cloud_write_guard SET maintenance = 1 WHERE id = 1").run();
  await expect(
    env.BOKLI_DB.prepare(
      `INSERT INTO cloud_operation_receipts (actor_user_id, operation, operation_id, payload, attempt_token)
       VALUES (1, 'sheet.save', 'key-2', '{}', 'tok-2')`,
    ).run(),
  ).rejects.toThrow(/BOKLI_MAINTENANCE/);
});
