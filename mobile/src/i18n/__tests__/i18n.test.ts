import i18n, { DEFAULT_LOCALE, LOCALES, currentLocale, list } from "@/i18n";
import { en } from "@/i18n/en";
import { uk } from "@/i18n/uk";
import { LOCALE_KEY, chooseLocale, restoreLocale, type LocaleKV } from "@/i18n/locale";

/** Плоский список шляхів до листків словника (масиви - з довжиною, щоб різна довжина теж ловилась). */
function paths(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (Array.isArray(node)) return [`${prefix}[${node.length}]`];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => paths(v, prefix ? `${prefix}.${k}` : k));
}

const leaves = (node: unknown, prefix = ""): [string, string][] => {
  if (typeof node === "string") return [[prefix, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
};

const placeholders = (s: string) => (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, "")).sort();

function memoryKV(initial?: string | null, failWrite = false): LocaleKV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  if (initial != null) map.set(LOCALE_KEY, initial);
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => {
      if (failWrite) throw new Error("disk full");
      map.set(k, v);
    },
  };
}

describe("словники en/uk", () => {
  it("мають однаковий набір ключів (і довжини масивів)", () => {
    expect(paths(en).sort()).toEqual(paths(uk).sort());
  });

  it("жоден рядок не порожній", () => {
    for (const [k, v] of [...leaves(en), ...leaves(uk)]) expect([k, v.trim().length > 0]).toEqual([k, true]);
  });

  it("плейсхолдери {{...}} збігаються в обох мовах", () => {
    const u = new Map(leaves(uk));
    for (const [k, v] of leaves(en)) expect([k, placeholders(v)]).toEqual([k, placeholders(u.get(k) ?? "")]);
  });

  it("в англійському словнику немає кирилиці, крім назви мови", () => {
    const bad = leaves(en).filter(([k, v]) => k !== "language.uk" && /[а-яіїєґ]/i.test(v));
    expect(bad).toEqual([]);
  });
});

describe("мова за замовчуванням і перемикання", () => {
  beforeEach(() => i18n.changeLanguage(DEFAULT_LOCALE));

  it("за замовчуванням англійська", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(LOCALES).toEqual(["en", "uk"]);
    expect(currentLocale()).toBe("en");
    expect(i18n.t("common.back")).toBe("Back");
  });

  it("новий користувач (порожнє сховище) -> en", async () => {
    await i18n.changeLanguage("uk");
    expect(await restoreLocale(memoryKV())).toBe("en");
    expect(currentLocale()).toBe("en");
  });

  it("збережений вибір відновлюється після 'перезапуску'", async () => {
    const kv = memoryKV();
    await chooseLocale("uk", kv);
    expect(kv.map.get(LOCALE_KEY)).toBe("uk");
    await i18n.changeLanguage("en"); // свіжий процес стартує з дефолту
    expect(await restoreLocale(kv)).toBe("uk");
    expect(i18n.t("common.back")).toBe("Назад");
  });

  it("перемикання миттєве і зворотне; list() читає поточну мову", async () => {
    const kv = memoryKV();
    expect(list("months")[0]).toBe("January");
    await chooseLocale("uk", kv);
    expect(list("months")[0]).toBe("січня");
    await chooseLocale("en", kv);
    expect(kv.map.get(LOCALE_KEY)).toBe("en");
    expect(list("months")[0]).toBe("January");
  });

  it("повідомляє підписникам (react-i18next) про зміну мови", async () => {
    const seen: string[] = [];
    const cb = (l: string) => seen.push(l);
    i18n.on("languageChanged", cb);
    await chooseLocale("uk", memoryKV());
    i18n.off("languageChanged", cb);
    expect(seen).toEqual(["uk"]);
  });

  it.each(["fr", "", "UK", "{}"])("пошкоджене значення %p -> en", async (bad) => {
    expect(await restoreLocale(memoryKV(bad))).toBe("en");
  });

  it("збій читання сховища -> en; збій запису не ламає перемикання", async () => {
    const broken: LocaleKV = { getItem: async () => Promise.reject(new Error("x")), setItem: async () => undefined };
    expect(await restoreLocale(broken)).toBe("en");
    await expect(chooseLocale("uk", memoryKV(null, true))).resolves.toBeUndefined();
    expect(currentLocale()).toBe("uk");
  });
});
