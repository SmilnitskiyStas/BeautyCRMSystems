// Спільна логіка інструментів i18n: читання словників, аналіз ICU, перевірка паритету.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MESSAGES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/messages");
export const PLURAL_CATEGORIES = ["one", "few", "many", "other"];
export const STATUSES = ["machine", "reviewed"];

export function namespaces(dir, locale) {
  const d = path.join(dir, locale);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith(".json") && !f.startsWith("_")).map((f) => f.slice(0, -5)).sort();
}

export function readNs(dir, locale, ns) {
  return JSON.parse(fs.readFileSync(path.join(dir, locale, `${ns}.json`), "utf8"));
}

/** { a: { b: "x" } } -> Map("a.b" -> "x"); нерядкові листки повертаються як помилки. */
export function flatten(obj, prefix = "", out = new Map(), bad = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out, bad);
    else bad.push(key);
  }
  return { map: out, bad };
}

export function setPath(obj, keyPath, value) {
  const parts = keyPath.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p];
  o[parts.at(-1)] = value;
}

/** Мінімальний аналізатор ICU: аргументи, теги, plural/select-гілки. Кидає Error на незбалансованих дужках. */
export function analyzeIcu(msg) {
  const res = { args: new Set(), tags: new Set(), plurals: [], selects: [] };
  for (const m of msg.matchAll(/<\/?([a-zA-Z][\w-]*)\s*>/g)) res.tags.add(m[1]);
  walk(msg, res);
  return res;
}

function matching(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  throw new Error("незбалансовані дужки {}");
}

function walk(s, res) {
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "'" && (s[i + 1] === "{" || s[i + 1] === "}")) {
      const end = s.indexOf("'", i + 1);
      i = end < 0 ? s.length : end + 1;
    } else if (ch === "}") {
      throw new Error("зайва закривальна дужка }");
    } else if (ch === "{") {
      const j = matching(s, i);
      const content = s.slice(i + 1, j);
      const head = /^\s*([A-Za-z_][\w.]*)\s*(?:,\s*([a-z]+)\s*(?:,|$))?/.exec(content);
      if (!head) throw new Error(`некоректний аргумент: {${content.slice(0, 20)}}`);
      const [whole, name, type] = head;
      res.args.add(name);
      if (type === "plural" || type === "selectordinal" || type === "select") {
        const branches = [];
        let r = content.slice(whole.length);
        for (;;) {
          r = r.replace(/^\s*(offset:\s*\d+\s*)?/, "");
          if (!r) break;
          const b = /^([^\s{]+)\s*\{/.exec(r);
          if (!b) throw new Error(`некоректна гілка в {${name}, ${type}}`);
          const open = b[0].length - 1;
          const close = matching(r, open);
          branches.push(b[1]);
          walk(r.slice(open + 1, close), res);
          r = r.slice(close + 1);
        }
        (type === "select" ? res.selects : res.plurals).push({ arg: name, type, branches });
      }
      i = j + 1;
    } else i++;
  }
}

const setEq = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const fmtSet = (s) => [...s].sort().join(", ") || "-";

/** Порівняння одного рядка uk/pl: повертає список проблем. */
export function compareMessage(key, uk, pl) {
  const errs = [];
  if (!uk.trim()) errs.push(`${key}: порожній uk`);
  if (!pl.trim()) errs.push(`${key}: порожній pl`);
  if (errs.length) return errs;
  let a, b;
  try {
    a = analyzeIcu(uk);
  } catch (e) {
    return [`${key}: uk ICU: ${e.message}`];
  }
  try {
    b = analyzeIcu(pl);
  } catch (e) {
    return [`${key}: pl ICU: ${e.message}`];
  }
  if (!setEq(a.args, b.args)) errs.push(`${key}: плейсхолдери uk {${fmtSet(a.args)}} != pl {${fmtSet(b.args)}}`);
  if (!setEq(a.tags, b.tags)) errs.push(`${key}: теги uk <${fmtSet(a.tags)}> != pl <${fmtSet(b.tags)}>`);
  for (const [lang, an] of [["uk", a], ["pl", b]]) {
    for (const p of an.plurals.filter((x) => x.type === "plural")) {
      const miss = PLURAL_CATEGORIES.filter((c) => !p.branches.includes(c));
      if (miss.length) errs.push(`${key}: ${lang} plural {${p.arg}} без гілок ${miss.join("/")}`);
    }
    for (const s of an.selects) if (!s.branches.includes("other")) errs.push(`${key}: ${lang} select {${s.arg}} без other`);
  }
  const shape = (an) => fmtSet(new Set([...an.plurals.map((p) => `${p.arg}:${p.type}`), ...an.selects.map((p) => `${p.arg}:select`)]));
  if (shape(a) !== shape(b)) errs.push(`${key}: plural/select-аргументи uk (${shape(a)}) != pl (${shape(b)})`);
  return errs;
}

/** Паритет uk <-> pl: namespace, ключі, ICU. Повертає масив помилок. */
export function checkParity(dir = MESSAGES_DIR) {
  const errs = [];
  const nsUk = namespaces(dir, "uk");
  const nsPl = namespaces(dir, "pl");
  for (const ns of nsUk) if (!nsPl.includes(ns)) errs.push(`pl: немає namespace ${ns}`);
  for (const ns of nsPl) if (!nsUk.includes(ns)) errs.push(`uk: немає namespace ${ns}`);
  for (const ns of nsUk.filter((n) => nsPl.includes(n))) {
    const u = flatten(readNs(dir, "uk", ns));
    const p = flatten(readNs(dir, "pl", ns));
    for (const k of [...u.bad, ...p.bad]) errs.push(`${ns}.${k}: значення має бути рядком або об'єктом`);
    for (const k of u.map.keys()) {
      if (!p.map.has(k)) errs.push(`${ns}.${k}: немає в pl`);
      else errs.push(...compareMessage(`${ns}.${k}`, u.map.get(k), p.map.get(k)));
    }
    for (const k of p.map.keys()) if (!u.map.has(k)) errs.push(`${ns}.${k}: немає в uk (uk - джерело)`);
  }
  return errs;
}
