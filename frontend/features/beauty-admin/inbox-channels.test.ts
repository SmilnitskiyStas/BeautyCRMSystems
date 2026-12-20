import { describe, expect, it } from "vitest";
import { DEMO_LOCATIONS, appointmentsSeed } from "../beauty-shared/demo-seed";
import { INITIAL_CHANNELS } from "./api/mock-data";
import { createMockInbox } from "./api/mock-inbox";
import { measureReply, replyWindowHint } from "./inbox-logic";

describe("лічильник і вікно відповіді (§36.7)", () => {
  it("utf8_bytes рахує байти, без textLimit діє глобальний ліміт", () => {
    const limit = { max: 1000, unit: "utf8_bytes" } as const;
    expect(measureReply("я".repeat(500), limit)).toEqual({ used: 1000, max: 1000, bytes: true, tooLong: false });
    expect(measureReply("я".repeat(501), limit).tooLong).toBe(true);
    expect(measureReply("я".repeat(501))).toEqual({ used: 501, max: 3500, bytes: false, tooLong: false });
    // 4096 utf16 слабший за 3500 кодових точок, доки сам не порушений.
    const tg = { max: 4096, unit: "utf16" } as const;
    expect(measureReply("а", tg).max).toBe(3500);
    expect(measureReply("😀".repeat(2049), tg)).toMatchObject({ max: 4096, tooLong: true });
  });

  it("підказка лише коли лишилось менше 3 год", () => {
    const now = Date.parse("2026-12-02T10:00:00Z");
    expect(replyWindowHint(undefined, now)).toBeNull();
    expect(replyWindowHint("2026-12-02T13:00:00Z", now)).toBeNull();
    expect(replyWindowHint("2026-12-02T12:30:00Z", now)).toBe("залишилось 2 год");
    expect(replyWindowHint("2026-12-02T10:30:00Z", now)).toBe("залишилось менше 1 год");
    expect(replyWindowHint("2026-12-02T09:00:00Z", now)).toBeNull();
  });

  it("mock: Instagram відповідає у вікні, після 24 год - reply_window_closed; фільтр каналу", async () => {
    let now = Date.now();
    const channels = structuredClone(INITIAL_CHANNELS);
    const appts = appointmentsSeed();
    const api = createMockInbox({ role: () => "owner", wait: false, now: () => now, locations: () => DEMO_LOCATIONS, appointments: () => appts, channels: () => channels, staffName: () => "" });
    expect((await api.getConversations({ filter: "all", channelType: "instagram" })).items.map((c) => c.id)).toEqual(["cv4"]);
    expect((await api.getConversation("cv4")).conversation).toMatchObject({ canReply: true, textLimit: { max: 1000, unit: "utf8_bytes" } });
    await expect(api.replyToConversation("cv4", "я".repeat(501), "key-long-1")).rejects.toMatchObject({ code: "invalid_length" });
    await api.replyToConversation("cv4", "Доброго дня", "key-first-1");

    now += 24 * 3_600_000;
    expect((await api.getConversation("cv4")).conversation).toMatchObject({ canReply: false, replyBlockedReason: "reply_window_closed" });
    await expect(api.replyToConversation("cv4", "Ще раз", "key-second-1")).rejects.toMatchObject({ status: 409, code: "reply_window_closed" });
    // Повтор того самого ключа після закриття вікна однаково успішний.
    await expect(api.replyToConversation("cv4", "Доброго дня", "key-first-1")).resolves.toBeTruthy();
  });
});
