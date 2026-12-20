// CSV для вичитки носієм: key, uk, pl, context, status, comment.
// Використання: node scripts/i18n/export-review.mjs [--ns calendar,clients] [--out i18n-review.csv] [--only-machine]
import fs from "node:fs";
import path from "node:path";
import { toCsv } from "./csv.mjs";
import { MESSAGES_DIR, flatten, namespaces, readNs } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = opt("--ns")?.split(",");
const out = opt("--out") ?? "i18n-review.csv";
const onlyMachine = args.includes("--only-machine");

const readJson = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d);
// _status.json: ключ повного шляху або namespace -> machine|reviewed (за замовчуванням machine).
const status = readJson(path.join(MESSAGES_DIR, "_status.json"), {});

const rows = [["key", "uk", "pl", "context", "status", "comment"]];
for (const ns of namespaces(MESSAGES_DIR, "uk")) {
  if (only && !only.includes(ns)) continue;
  const uk = flatten(readNs(MESSAGES_DIR, "uk", ns)).map;
  const pl = flatten(readNs(MESSAGES_DIR, "pl", ns)).map;
  const ctx = flatten(readJson(path.join(MESSAGES_DIR, "_context", `${ns}.json`), {})).map;
  for (const [k, v] of uk) {
    const key = `${ns}.${k}`;
    const st = status[key] ?? status[ns] ?? "machine";
    if (onlyMachine && st === "reviewed") continue;
    // _context: рядок або { screen, maxLength, note } -> "screen; maxLength; note"
    const c = [...ctx].filter(([ck]) => ck === k || ck.startsWith(`${k}.`)).map(([, cv]) => cv);
    rows.push([key, v, pl.get(k) ?? "", c.join("; "), st, ""]);
  }
}
fs.writeFileSync(out, toCsv(rows));
console.log(`i18n: записано ${rows.length - 1} рядків у ${out}`);
