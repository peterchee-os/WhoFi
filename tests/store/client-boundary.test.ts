import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const roots = ["app", "components", "lib"];
const forbidden = [
  "@supabase/supabase-js",
  "@/lib/db/",
  "@/lib/store/index",
  "@/lib/store/remote-stores",
  "@/lib/store/table-io",
  "@/lib/store/file-stores"
];

test("client modules do not import the Supabase server client", () => {
  const offenders: string[] = [];
  for (const file of walk(process.cwd())) {
    const source = readFileSync(file, "utf8");
    if (!source.includes("\"use client\"") && !source.includes("'use client'")) continue;
    for (const token of forbidden) {
      if (source.includes(token)) offenders.push(`${file} imports ${token}`);
    }
  }
  assert.deepEqual(offenders, []);
});

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const root of roots) {
    collect(join(directory, root), files);
  }
  return files;
}

function collect(directory: string, files: string[]) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      if (entry === "node_modules" || entry === ".next") continue;
      collect(path, files);
      continue;
    }
    if (path.endsWith(".ts") || path.endsWith(".tsx")) files.push(path);
  }
}
