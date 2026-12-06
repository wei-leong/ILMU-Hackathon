#!/usr/bin/env node
// Embeds drizzle/*.sql migrations as string literals into
// workers/generated/migrations.ts so tests running inside workerd can apply
// them without filesystem access.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const journal = JSON.parse(
  fs.readFileSync(path.join(root, "drizzle", "meta", "_journal.json"), "utf8"),
);

let out = `/**
 * Migration SQL embedded as string literals so tests running inside workerd
 * can apply them without filesystem access. Generated from drizzle/*.sql by
 * scripts/embed-migrations.mjs — do not edit by hand.
 */

export const MIGRATIONS: Record<string, string> = {
`;

for (const entry of journal.entries) {
  const sql = fs.readFileSync(path.join(root, "drizzle", `${entry.tag}.sql`), "utf8");
  out += `  ${JSON.stringify(entry.tag)}: ${JSON.stringify(sql)},\n`;
}
out += `};\n`;

const dest = path.join(root, "workers", "generated", "migrations.ts");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out);
console.log(`written ${path.relative(root, dest)}`);
