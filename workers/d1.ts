/**
 * Drizzle D1 adapter + raw SQL batch helper.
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
  if (statements.length === 0) return [];
  const session = db.withSession("first-primary");
  return session.batch(
    statements.map((statement) => session.prepare(statement.sql).bind(...(statement.params ?? []))),
  );
}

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

/** Typed Drizzle wrapper over the D1 binding. */
export function drizzleFor(db: BokliDb) {
  return drizzle(db as never);
}
