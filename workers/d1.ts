/**
 * Drizzle D1 adapter + raw SQL batch helper.
 *
 * The D1 binding is used through drizzle's D1 driver for typed reads, while
 * the atomic write engine compiles parameterized statements with
 * SQLiteSyncDialect.sqlToQuery() and executes them in one native D1 batch on
 * env.BOKLI_DB.withSession("first-primary").
 */

import { drizzle } from "drizzle-orm/d1";

export type BokliDb = D1Database;
export interface D1BatchStatementSpec {
  sql: string;
  params?: unknown[];
}

/**
 * Execute a list of raw parameterized statements as ONE atomic D1 batch
 * inside a first-primary session. All statements commit or none do.
 */
export async function runD1SqlBatch(
  db: BokliDb,
  statements: readonly D1BatchStatementSpec[],
): Promise<D1Result<unknown>[]> {
  const session = db.withSession("first-primary");
  return session.batch(
    statements.map((statement) => db.prepare(statement.sql).bind(...(statement.params ?? []))),
  );
}

/** Run one parameterized read query, returning rows. */
export interface SqlRow {
  [column: string]: unknown;
}

export async function queryRows(db: BokliDb, sql: string, params: unknown[] = []): Promise<SqlRow[]> {
  const result = await db
    .prepare(sql)
    .bind(...params)
    .all<SqlRow>();
  return result.results ?? [];
}

/** Typed Drizzle wrapper over the D1 binding (reads convenience). */
export function drizzleFor(db: BokliDb) {
  return drizzle(db as never);
}
