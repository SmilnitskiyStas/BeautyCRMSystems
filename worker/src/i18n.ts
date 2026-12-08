import { PL } from "./i18n.pl";
// Мова клієнтських текстів воркера (Telegram-чат клієнта): словники uk/en з однаковим набором ключів,
// дата/час/місяці/ціна за мовою. Мова зберігається в beauty_conversations.language (en|uk|pl, NULL = типова en);
// дзеркалить backend (BeautyCrm.Infrastructure.AI.Beauty.Conversations.ChatLanguages/ChatStrings/ChatFormat).

export type Lang = "en" | "uk" | "pl";
export const LANGS: readonly Lang[] = ["en", "uk", "pl"];
/** Нові користувачі й NULL у БД -> англійська. */
export const DEFAULT_LANG: Lang = "en";

export const isLang = (v: unknown): v is Lang => v === "en" || v === "uk" || v === "pl";
/** Невідоме/порожнє -> типова мова (en). */
export const normalizeLang = (v: unknown): Lang => (typeof v === "string" && isLang(v.trim().toLowerCase()) ? (v.trim().toLowerCase() as Lang) : DEFAULT_LANG);

const UK: Record<string, string> = {
  "reminder.head": "Нагадуємо про ваш візит: {0}, {1}{2}.",
  "reminder.place": "Заклад: {0}.",
  "reminder.cancel_hint": "Скасувати чи перенести — напишіть сюди.",
  "reminder.stop": "Щоб не отримувати нагадування, напишіть «Стоп».",
  "reminder.visit": "візит",
  "reminder.legacy": "Нагадуємо: ваш візит {0} ({1}).",
  "reminder.lead.1h": "через 1 годину",
  "reminder.lead.2h": "через 2 години",
  "reminder.lead.24h": "завтра",
  "confirm.hello_name": "Вітаємо, {0}!",
  "confirm.hello": "Вітаємо!",
  "confirm.booked": "Ваш запис підтверджено.",
  "confirm.location": "Заклад: {0}",
  "confirm.address": "Адреса: {0}",
  "confirm.service": "Послуга: {0}",
  "confirm.specialist": "Майстер: {0}",
  "confirm.datetime": "Дата й час: {0}",
  "confirm.bye": "Чекаємо на вас!",
  "review.ask": "Дякуємо за візит! Залиште, будь ласка, відгук.",
  "winback.text": "{0}, ми давно вас не бачили! Запишіться на візит.",
  "winback.greeting": "Вітаємо",
  "campaign.no_end": "без обмеження строку",
  "campaign.today": "сьогодні",
  "campaign.all_services": "усі послуги",
  "campaign.period": "діє з {0} по {1}",
  "campaign.period_open": "діє з {0}, {1}",
  "campaign.terms": "Умови: знижка {0} на {1}, {2}. Одна знижка на запис, не сумується з іншими акціями.",
  "campaign.your_code": "Ваш код: {0}",
  "campaign.book_with_code": "Щоб записатися зі знижкою, напишіть сюди код {0}",
  "campaign.book_plain": "Щоб записатися, напишіть «Записатися».",
  "campaign.btn_book_discount": "🎟 Записатися зі знижкою",
  "campaign.btn_book": "📅 Записатися",
  "campaign.btn_off": "🔕 Не надсилати акції",
  "unsubscribe.note": "Щоб не отримувати акції, напишіть «не надсилати акції» (або «Стоп» — тоді вимкнуться й нагадування).",
  "unsubscribe.note_buttons": "Щоб не отримувати акції, напишіть «Стоп» або натисніть кнопку «Не надсилати акції».",
};

const EN: Record<string, string> = {
  "reminder.head": "Reminder about your visit: {0}, {1}{2}.",
  "reminder.place": "Venue: {0}.",
  "reminder.cancel_hint": "To cancel or reschedule, just write here.",
  "reminder.stop": "To stop receiving reminders, write “Stop”.",
  "reminder.visit": "visit",
  "reminder.legacy": "Reminder: your visit {0} ({1}).",
  "reminder.lead.1h": "in 1 hour",
  "reminder.lead.2h": "in 2 hours",
  "reminder.lead.24h": "tomorrow",
  "confirm.hello_name": "Hello, {0}!",
  "confirm.hello": "Hello!",
  "confirm.booked": "Your appointment is confirmed.",
  "confirm.location": "Venue: {0}",
  "confirm.address": "Address: {0}",
  "confirm.service": "Service: {0}",
  "confirm.specialist": "Specialist: {0}",
  "confirm.datetime": "Date and time: {0}",
  "confirm.bye": "See you soon!",
  "review.ask": "Thank you for your visit! Please leave a review.",
  "winback.text": "{0}, we have not seen you for a while! Book a visit.",
  "winback.greeting": "Hello",
  "campaign.no_end": "no end date",
  "campaign.today": "today",
  "campaign.all_services": "all services",
  "campaign.period": "valid from {0} to {1}",
  "campaign.period_open": "valid from {0}, {1}",
  "campaign.terms": "Terms: {0} off {1}, {2}. One discount per booking, cannot be combined with other offers.",
  "campaign.your_code": "Your code: {0}",
  "campaign.book_with_code": "To book with the discount, write the code {0} here",
  "campaign.book_plain": "To book, write “Book”.",
  "campaign.btn_book_discount": "🎟 Book with discount",
  "campaign.btn_book": "📅 Book",
  "campaign.btn_off": "🔕 Stop offers",
  "unsubscribe.note": "To stop receiving offers, write “stop offers” (or “Stop” — that also turns off reminders).",
  "unsubscribe.note_buttons": "To stop receiving offers, write “Stop” or tap the “Stop offers” button.",
};

export const STRINGS: Readonly<Record<Lang, Readonly<Record<string, string>>>> = { uk: UK, en: EN, pl: PL };

/** Рядок за ключем і мовою з підстановкою `{0}`, `{1}`…; відсутній ключ повертається як є (не валить розсилку). */
export function tr(lang: unknown, key: string, ...args: (string | number)[]): string {
  const l = normalizeLang(lang);
  const s = STRINGS[l][key] ?? STRINGS[DEFAULT_LANG][key] ?? key;
  return s.replace(/\{(\d+)\}/g, (m, i: string) => (args[Number(i)] === undefined ? m : String(args[Number(i)])));
}

const LOCALE: Record<Lang, string> = { uk: "uk-UA", en: "en-US", pl: "pl-PL" };
const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(lang: Lang, tz: string, key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${lang}|${tz}|${key}`;
  let f = cache.get(k);
  if (!f) { f = new Intl.DateTimeFormat(LOCALE[lang], { timeZone: tz, ...opts }); cache.set(k, f); }
  return f;
}
const parts = (f: Intl.DateTimeFormat, d: Date): Record<string, string> => {
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) if (p.type !== "literal") o[p.type] = p.value;
  return o;
};

/** uk: «пт, 30.10 о 14:30» (24 год); en: «Fri, Oct 30 at 2:30 PM» (12 год) — у зоні закладу. */
export function formatVisitShort(date: Date, tz: string, lang?: unknown): string {
  const l = normalizeLang(lang);
  if (l === "uk") {
    const o = parts(fmt(l, tz, "short", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), date);
    return `${o.weekday}, ${o.day}.${o.month} о ${o.hour}:${o.minute}`;
  }
  if (l === "pl") {
    const o = parts(fmt(l, tz, "short", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), date);
    return `${o.weekday!.replace(/\.$/, "")}, ${o.day}.${o.month} o ${o.hour}:${o.minute}`;
  }
  const o = parts(fmt(l, tz, "short", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h12" }), date);
  return `${o.weekday}, ${o.month} ${o.day} at ${o.hour}:${o.minute} ${o.dayPeriod}`;
}

/** uk: «12 січня 2026 р. о 14:30»; en: «January 12, 2026 at 2:30 PM». Невалідна зона -> UTC, лист не падає. */
export function formatVisitLong(date: Date, timeZone: string, lang?: unknown): string {
  const l = normalizeLang(lang);
  let tz = timeZone;
  try { fmt(l, tz, "probe", {}).format(date); } catch { tz = "UTC"; }
  const day = fmt(l, tz, "long-date", { day: "numeric", month: "long", year: "numeric" }).format(date);
  if (l === "pl") return `${day} o ${fmt(l, tz, "long-time", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)}`;
  if (l === "uk") return `${day} о ${fmt(l, tz, "long-time", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)}`;
  return `${day} at ${fmt(l, tz, "long-time", { hour: "numeric", minute: "2-digit", hourCycle: "h12" }).format(date)}`;
}

/** Ціна: uk/pl «900 ₴», en «₴900»; для інших валют «900 USD» в обох. */
export function formatMoney(lang: unknown, amount: number, currency = "UAH"): string {
  const n = Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace(/\.?0+$/, "");
  if (!/^(uah|грн|₴)$/i.test(currency)) return `${n} ${currency}`;
  return normalizeLang(lang) === "en" ? `₴${n}` : `${n} ₴`;
}
