import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { checkMigrations } from "../check-migrations.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "..", "..");
const checker = path.join(root, "scripts", "check-migrations.mjs");

function runChecker(cwd) {
  try {
    const stdout = execFileSync(process.execPath, [checker], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout, stderr: "" };
  } catch (error) {
    return { ok: false, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? "") };
  }
}

test("real drizzle/ migration chain passes the checker", () => {
  assert.deepEqual(checkMigrations(path.join(root, "drizzle")), []);
  const result = runChecker(root);
  assert.ok(result.ok, `expected pass, got: ${result.stderr || result.stdout}`);
  assert.match(result.stdout, /OK: 2 migrations verified/);
});

test("checker fails when the snapshot chain is broken", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bokli-migrations-"));
  try {
    fs.cpSync(path.join(root, "drizzle"), path.join(tmp, "drizzle"), { recursive: true });
    const brokenSnapshot = path.join(tmp, "drizzle", "meta", "0001_locks_and_guards_snapshot.json");
    const snapshot = JSON.parse(fs.readFileSync(brokenSnapshot, "utf8"));
    snapshot.prevId = "00000000-0000-0000-0000-00000000dead";
    fs.writeFileSync(brokenSnapshot, JSON.stringify(snapshot, null, 2));
    const result = runChecker(tmp);
    assert.ok(!result.ok, "expected the broken chain to fail");
    assert.match(result.stderr + result.stdout, /prevId/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("checker fails when a migration SQL file is missing", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bokli-migrations-"));
  try {
    fs.cpSync(path.join(root, "drizzle"), path.join(tmp, "drizzle"), { recursive: true });
    fs.rmSync(path.join(tmp, "drizzle", "0001_locks_and_guards.sql"));
    const result = runChecker(tmp);
    assert.ok(!result.ok, "expected the missing SQL file to fail");
    assert.match(result.stderr + result.stdout, /missing SQL file/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
