#!/usr/bin/env node
// Verifies the drizzle/ migration chain: journal entries, SQL files exist,
// statement-breakpoint separation, and snapshot prevId linkage.
// Usage: node scripts/check-migrations.mjs [drizzle-dir]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_PREV_ID = "00000000-0000-0000-0000-000000000000";

export function checkMigrations(drizzleDir) {
  const problems = [];
  const metaDir = path.join(drizzleDir, "meta");
  const journalPath = path.join(metaDir, "_journal.json");
  if (!fs.existsSync(journalPath)) {
    return ["drizzle/meta/_journal.json is missing"];
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));

  if (journal.dialect !== "sqlite") {
    problems.push(`journal dialect must be "sqlite" (got ${journal.dialect})`);
  }
  if (!Array.isArray(journal.entries) || journal.entries.length === 0) {
    problems.push("journal must contain at least one entry");
    return problems;
  }

  const seenTags = new Set();
  let expectedIdx = 0;
  for (const entry of journal.entries) {
    if (entry.idx !== expectedIdx) {
      problems.push(`entry idx out of order: expected ${expectedIdx}, got ${entry.idx}`);
    }
    expectedIdx += 1;
    if (!entry.tag || seenTags.has(entry.tag)) {
      problems.push(`duplicate or missing tag: ${entry.tag}`);
    }
    seenTags.add(entry.tag);
    const sqlFile = path.join(drizzleDir, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlFile)) {
      problems.push(`missing SQL file: drizzle/${entry.tag}.sql`);
      continue;
    }
    const sql = fs.readFileSync(sqlFile, "utf8");
    if (sql.trim() === "") {
      problems.push(`empty migration: drizzle/${entry.tag}.sql`);
    }
    const statements = sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
    if (statements.length === 0) {
      problems.push(`no statements found in drizzle/${entry.tag}.sql`);
    }
    const snapshotFile = path.join(metaDir, `${entry.tag}_snapshot.json`);
    if (!fs.existsSync(snapshotFile)) {
      problems.push(`missing snapshot: drizzle/meta/${entry.tag}_snapshot.json`);
    }
  }

  let previousId = ROOT_PREV_ID;
  for (const entry of journal.entries) {
    const snapshotFile = path.join(metaDir, `${entry.tag}_snapshot.json`);
    if (!fs.existsSync(snapshotFile)) continue;
    const snapshot = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
    if (snapshot.prevId !== previousId) {
      problems.push(
        `${entry.tag}_snapshot.json prevId ${snapshot.prevId} does not chain to ${previousId}`,
      );
    }
    if (!snapshot.id || snapshot.id === previousId) {
      problems.push(`${entry.tag}_snapshot.json has invalid id ${snapshot.id}`);
    }
    previousId = snapshot.id;
  }

  return problems;
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntry) {
  const dir = path.resolve(process.argv[2] ?? path.join(process.cwd(), "drizzle"));
  const problems = checkMigrations(dir);
  if (problems.length > 0) {
    console.error("FAIL: migration chain problems:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  const journal = JSON.parse(fs.readFileSync(path.join(dir, "meta", "_journal.json"), "utf8"));
  console.log(
    `OK: ${journal.entries.length} migrations verified (journal, SQL files, breakpoints, snapshot chain)`,
  );
}
