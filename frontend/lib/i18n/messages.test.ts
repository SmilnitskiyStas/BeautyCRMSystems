import { describe, expect, it } from "vitest";
import { analyzeIcu, checkParity, compareMessage } from "../../../scripts/i18n/lib.mjs";
import { NAMESPACES } from "./config";
import { MESSAGES } from "./messages";

describe("словники uk/pl", () => {
  it("паритет ключів, ICU-плейсхолдерів і plural-гілок", () => {
    expect(checkParity()).toEqual([]);
  });
  it("NAMESPACES збігається з підключеними словниками", () => {
    expect(Object.keys(MESSAGES.uk).sort()).toEqual([...NAMESPACES].sort());
    expect(Object.keys(MESSAGES.pl).sort()).toEqual([...NAMESPACES].sort());
  });
});

describe("перевірка ICU", () => {
  it("знаходить аргументи й гілки", () => {
    const a = analyzeIcu("{n, plural, one {# a {x}} other {b}} <b>t</b>");
    expect([...a.args].sort()).toEqual(["n", "x"]);
    expect((a.plurals as { branches: string[] }[])[0].branches).toEqual(["one", "other"]);
    expect([...a.tags]).toEqual(["b"]);
  });
  it("ловить різні плейсхолдери, неповний plural і зламані дужки", () => {
    expect(compareMessage("k", "Привіт, {name}", "Cześć, {nazwa}")).toHaveLength(1);
    expect(compareMessage("k", "{n, plural, one {a} few {b} many {c} other {d}}", "{n, plural, one {a} other {d}}")[0]).toMatch(/few\/many/);
    expect(compareMessage("k", "{a}", "{a")[0]).toMatch(/pl ICU/);
    expect(compareMessage("k", "x", " ")[0]).toMatch(/порожній pl/);
  });
});
