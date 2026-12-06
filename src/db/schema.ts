/**
 * Drizzle SQLite schema — single source of truth mirrored by
 * drizzle/0000_init_schema.sql (structure) and drizzle/0001_locks_and_guards.sql
 * (triggers & guard seed).
 *
 * All monetary columns are INTEGER sen. Dates are TEXT YYYY-MM-DD, months are
 * TEXT YYYY-MM (Asia/Kuala_Lumpur wall time).
 */

import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull(),
    createdAt: text("created_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
    updatedAt: text("updated_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
  },
  (table) => [uniqueIndex("uq_users_username").on(table.username)],
);

export const userEmails = sqliteTable(
  "user_emails",
  {
    email: text("email").primaryKey().notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
  },
  (table) => [uniqueIndex("uq_user_emails_user").on(table.userId)],
);

export const dailySheets = sqliteTable(
  "daily_sheets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    date: text("date").notNull(),
    cashSen: integer("cash_sen").default(0).notNull(),
    tngSen: integer("tng_sen").default(0).notNull(),
    note: text("note"),
    createdAt: text("created_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
    updatedAt: text("updated_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
  },
  (table) => [uniqueIndex("uq_daily_sheets_date").on(table.date)],
);

export const costLines = sqliteTable(
  "cost_lines",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    dailySheetId: integer("daily_sheet_id")
      .notNull()
      .references(() => dailySheets.id, { onDelete: "cascade" }),
    amountSen: integer("amount_sen").notNull(),
    category: text("category").notNull(),
    note: text("note"),
    createdAt: text("created_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
  },
  (table) => [
    index("ix_cost_lines_sheet").on(table.dailySheetId),
    uniqueIndex("uq_cost_lines_sheet_category_note")
      .on(table.dailySheetId, table.category, table.note)
      .where(sql`note IS NOT NULL`),
    uniqueIndex("uq_cost_lines_sheet_category_null_note")
      .on(table.dailySheetId, table.category)
      .where(sql`note IS NULL`),
  ],
);

export const operatingExpenses = sqliteTable(
  "operating_expenses",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    month: text("month").notNull(),
    type: text("type").notNull(),
    amountSen: integer("amount_sen").notNull(),
    note: text("note"),
    createdAt: text("created_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
    updatedAt: text("updated_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
  },
  (table) => [
    index("ix_operating_expenses_month").on(table.month),
    uniqueIndex("uq_opex_month_type_note")
      .on(table.month, table.type, table.note)
      .where(sql`note IS NOT NULL`),
    uniqueIndex("uq_opex_month_type_null_note")
      .on(table.month, table.type)
      .where(sql`note IS NULL`),
  ],
);

export const monthCloses = sqliteTable(
  "month_closes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    month: text("month").notNull(),
    revenueSen: integer("revenue_sen").notNull(),
    dailyCostSen: integer("daily_cost_sen").notNull(),
    grossSen: integer("gross_sen").notNull(),
    operatingSen: integer("operating_sen").notNull(),
    netSen: integer("net_sen").notNull(),
    cashOnHandSen: integer("cash_on_hand_sen"),
    tngOnHandSen: integer("tng_on_hand_sen"),
    note: text("note"),
    closedAt: text("closed_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
    reopenedAt: text("reopened_at"),
    reopenReason: text("reopen_reason"),
  },
  (table) => [uniqueIndex("uq_month_closes_month").on(table.month)],
);

export const monthCloseEvents = sqliteTable(
  "month_close_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).notNull(),
    month: text("month").notNull(),
    action: text("action").notNull(),
    at: text("at").notNull(),
    reason: text("reason"),
    snapshot: text("snapshot").notNull(),
    actorUserId: integer("actor_user_id").references(() => users.id),
    actorRole: text("actor_role"),
  },
  (table) => [index("ix_month_close_events_month").on(table.month)],
);

export const cloudWriteGuard = sqliteTable("cloud_write_guard", {
  id: integer("id").primaryKey().notNull(),
  maintenance: integer("maintenance").default(0).notNull(),
  checkCode: text("check_code"),
});

export const cloudOperationReceipts = sqliteTable(
  "cloud_operation_receipts",
  {
    actorUserId: integer("actor_user_id")
      .notNull()
      .references(() => users.id),
    operation: text("operation").notNull(),
    operationId: text("operation_id").notNull(),
    payload: text("payload").notNull(),
    attemptToken: text("attempt_token").notNull(),
    status: integer("status"),
    result: text("result"),
    createdAt: text("created_at").default(sql`(CURRENT_TIMESTAMP)`).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.actorUserId, table.operation, table.operationId] }),
  ],
);
