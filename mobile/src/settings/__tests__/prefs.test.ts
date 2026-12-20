import i18n from "@/i18n";
import { clockLabel } from "@/lib/clock";
import { slotLabel, timeLabel } from "@/lib/dates";
import { formatWhen } from "@/lib/format";
import { DEFAULT_PREFS, PREFS_KEY, parsePrefs, restorePrefs, setPrefs, startPrefsPersistence, usePrefs, type PrefsKV } from "../prefs";
import { daysSince, styleNudgeCandidate, visitHistory } from "@/features/home/nudgeLogic";
import type { AppointmentRecord } from "@/storage/tokenStore";

const kv = (initial?: string): PrefsKV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  if (initial) map.set(PREFS_KEY, initial);
  return { map, getItem: async (k) => map.get(k) ?? null, setItem: async (k, v) => void map.set(k, v) };
};

beforeEach(async () => {
  usePrefs.setState(DEFAULT_PREFS);
  await i18n.changeLanguage("en");
});

describe("формат часу 12/24", () => {
  it("24 год за замовчуванням", () => {
    expect(clockLabel(14, 5)).toBe("14:05");
    expect(timeLabel("2026-12-04T09:00:00+02:00")).toBe("09:00");
  });
  it("12 год: AM/PM англійською, дп/пп українською, 0 і 12 коректні", async () => {
    setPrefs({ timeFormat: "12" });
    expect(clockLabel(14, 5)).toBe("2:05 PM");
    expect(clockLabel(0, 0)).toBe("12:00 AM");
    expect(clockLabel(12, 30)).toBe("12:30 PM");
    expect(formatWhen("2026-12-04T09:15:00+02:00")).toBe("December 4, 9:15 AM");
    expect(slotLabel("2026-12-04T21:00:00+02:00")).toBe("Fri, December 4 · 9:00 PM");
    await i18n.changeLanguage("uk");
    expect(clockLabel(21, 0)).toBe("9:00 пп");
  });
});

describe("налаштування на пристрої", () => {
  it("дефолти для нового користувача й пошкоджених даних", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{oops")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ timeFormat: "99", styleNudge: "yes" }))).toEqual(DEFAULT_PREFS);
  });
  it("збереження і відновлення", async () => {
    const store = kv();
    const stop = startPrefsPersistence(store);
    setPrefs({ timeFormat: "12", styleNudge: false });
    stop();
    usePrefs.setState(DEFAULT_PREFS);
    expect(await restorePrefs(store)).toMatchObject({ timeFormat: "12", styleNudge: false });
    expect(usePrefs.getState().timeFormat).toBe("12");
  });
});

const rec = (id: string, startsAt: string, status?: string): AppointmentRecord =>
  ({ localId: id.padEnd(8, "x"), tenantSlug: "t", locationName: "Salon", serviceName: "Haircut", specialistName: "A", startsAt, status, createdAt: startsAt }) as AppointmentRecord;

describe("підказка «оновити стиль»", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("через 30+ днів після візиту", () => {
    const r = rec("old1", "2026-10-20T10:00:00+02:00", "completed");
    expect(styleNudgeCandidate([r], now)?.localId).toBe(r.localId);
    expect(daysSince(r.startsAt, now)).toBe(42);
  });
  it("не показується: менше 30 днів, закритий, скасований, є майбутній запис", () => {
    expect(styleNudgeCandidate([rec("new1", "2026-11-20T10:00:00+02:00", "completed")], now)).toBeNull();
    const old = rec("old2", "2026-10-01T10:00:00+02:00", "completed");
    expect(styleNudgeCandidate([old], now, old.localId)).toBeNull();
    expect(styleNudgeCandidate([rec("can1", "2026-10-01T10:00:00+02:00", "cancelled")], now)).toBeNull();
    expect(styleNudgeCandidate([old, rec("fut1", "2026-12-10T10:00:00+02:00", "confirmed")], now)).toBeNull();
    expect(styleNudgeCandidate([], now)).toBeNull();
  });
  it("історія: лише минуле, найновіше першим", () => {
    const h = visitHistory([rec("a1", "2026-10-01T10:00:00+02:00"), rec("b1", "2026-11-01T10:00:00+02:00"), rec("c1", "2026-12-10T10:00:00+02:00")], now);
    expect(h.map((x) => x.localId.slice(0, 2))).toEqual(["b1", "a1"]);
  });
});
