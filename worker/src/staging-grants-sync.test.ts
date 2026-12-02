import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** TASK-800: staging GRANT-и (deploy/staging/db/grants.sql) не мають розходитись зі scripts/dev/setup-db.ps1. */
function statements(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--") && l.trim() !== "")
    .join(" ")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

describe("staging grants", () => {
  it("grants.sql matches the $grants block of setup-db.ps1", () => {
    const ps = readFileSync(new URL("../../scripts/dev/setup-db.ps1", import.meta.url), "utf8");
    const dev = /\$grants = @"\r?\n([\s\S]*?)\r?\n"@/.exec(ps)![1]!;
    const staging = readFileSync(new URL("../../deploy/staging/db/grants.sql", import.meta.url), "utf8");
    expect(statements(staging)).toEqual(statements(dev));
    expect(statements(staging).length).toBeGreaterThan(10);
  });

  it("worker may update only last_error and last_error_at of beauty_channels (ADR-029 §36.2)", () => {
    const staging = readFileSync(new URL("../../deploy/staging/db/grants.sql", import.meta.url), "utf8");
    const writes = statements(staging).filter((s) =>
      /^GRANT\b/.test(s) && /\b(INSERT|UPDATE|DELETE|ALL)\b/.test(s) && /\bbeauty_channels\b/.test(s) && s.includes("beautycrm_worker"));
    expect(writes).toEqual(["GRANT UPDATE (last_error, last_error_at) ON beauty_channels TO beautycrm_worker"]);
  });
});
