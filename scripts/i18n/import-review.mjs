// Повертає правки носія з CSV у messages/pl/*.json (лише змінені рядки) і оновлює messages/_status.json.
// Використання: node scripts/i18n/import-review.mjs <file.csv> [--dry]
import fs from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv.mjs";
import { MESSAGES_DIR, STATUSES, compareMessage, flatten, readNs, setPath } from "./lib.mjs";

const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error("Використання: node scripts/i18n/import-review.mjs <file.csv> [--dry]");
  process.exit(2);
}
const dry = rest.includes("--dry");
const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"));
const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
for (const need of ["key", "uk", "pl", "status"]) {
  if (!(need in col)) {
    console.error(`У CSV немає колонки ${need}`);
    process.exit(2);
  }
}

const statusFile = path.join(MESSAGES_DIR, "_status.json");
const status = fs.existsSync(statusFile) ? JSON.parse(fs.readFileSync(statusFile, "utf8")) : {};
const cache = {};
const load = (ns) => (cache[ns] ??= { pl: readNs(MESSAGES_DIR, "pl", ns), uk: flatten(readNs(MESSAGES_DIR, "uk", ns)).map, dirty: false });

const errors = [];
let changed = 0;
let statusChanged = 0;
for (const r of rows) {
  const key = r[col.key]?.trim();
  const [ns, ...p] = (key ?? "").split(".");
  const k = p.join(".");
  const st = (r[col.status] ?? "").trim() || "machine";
  if (!STATUSES.includes(st)) {
    errors.push(`${key}: невідомий status "${st}" (machine|reviewed)`);
    continue;
  }
  let d;
  try {
    d = load(ns);
  } catch {
    errors.push(`${key}: невідомий namespace`);
    continue;
  }
  const ukText = d.uk.get(k);
  if (ukText === undefined) {
    errors.push(`${key}: немає такого ключа`);
    continue;
  }
  const next = r[col.pl] ?? "";
  const cur = flatten(d.pl).map.get(k) ?? "";
  if (next !== cur) {
    const errs = compareMessage(key, ukText, next);
    if (errs.length) {
      errors.push(...errs);
      continue;
    }
    setPath(d.pl, k, next);
    d.dirty = true;
    changed++;
  }
  const curSt = status[key] ?? status[ns] ?? "machine";
  if (st !== curSt) {
    status[key] = st;
    statusChanged++;
  }
}

if (!dry) {
  for (const [ns, d] of Object.entries(cache)) {
    if (d.dirty) fs.writeFileSync(path.join(MESSAGES_DIR, "pl", `${ns}.json`), JSON.stringify(d.pl, null, 2) + "\n");
  }
  if (statusChanged) fs.writeFileSync(statusFile, JSON.stringify(status, null, 2) + "\n");
}
console.log(`i18n: змінено pl-рядків ${changed}, статусів ${statusChanged}${dry ? " (dry-run)" : ""}`);
if (errors.length) {
  console.error(`i18n: пропущено через помилки: ${errors.length}`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
