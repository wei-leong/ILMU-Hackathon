import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cloudOperationReceipts,
  cloudWriteGuard,
  costLines,
  dailySheets,
  monthCloseEvents,
  monthCloses,
  operatingExpenses,
  userEmails,
  users,
} from "./schema";

const NAME = Symbol.for("drizzle:Name");
const COLUMNS = Symbol.for("drizzle:Columns");

type DrizzleTable = {
  [NAME]: string;
  [COLUMNS]: Record<string, { name: string; columnType: string }>;
};

function asTable(table: unknown): DrizzleTable {
  return table as DrizzleTable;
}

const INIT_SQL = readFileSync(resolve(import.meta.dirname, "../../drizzle/0000_init_schema.sql"), "utf8");

describe("drizzle schema", () => {
  it("declares every expected table", () => {
    const declared = [
      users,
      userEmails,
      dailySheets,
      costLines,
      operatingExpenses,
      monthCloses,
      monthCloseEvents,
      cloudWriteGuard,
      cloudOperationReceipts,
    ].map((table) => asTable(table)[NAME]);
    expect(declared).toEqual([
      "users",
      "user_emails",
      "daily_sheets",
      "cost_lines",
      "operating_expenses",
      "month_closes",
      "month_close_events",
      "cloud_write_guard",
      "cloud_operation_receipts",
    ]);
  });

  it("stores all money as INTEGER sen columns", () => {
    for (const table of [dailySheets, costLines, operatingExpenses, monthCloses]) {
      const columns = Object.values(asTable(table)[COLUMNS]).filter((column) =>
        /_sen$/.test(column.name),
      );
      expect(columns.length).toBeGreaterThan(0);
      for (const column of columns) {
        expect(column.columnType).toBe("SQLiteInteger");
      }
    }
  });

  it("declares the unique date index on daily_sheets (schema + migration agree)", () => {
    expect(asTable(dailySheets)[COLUMNS].date.name).toBe("date");
    expect(INIT_SQL).toContain(
      "CREATE UNIQUE INDEX `uq_daily_sheets_date` ON `daily_sheets` (`date`);",
    );
  });
});
