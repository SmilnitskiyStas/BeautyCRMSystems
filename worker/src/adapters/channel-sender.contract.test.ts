import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { TenantDb } from "../db/tenant-db";
import type { StoredMessage } from "../ports";
import { isChannelErrorCode } from "../jobs/beauty-common";
import { CHANNEL_CAPABILITIES, capabilitiesFor } from "./channel-capabilities";
import { writeCredentials } from "./channel-crypto";
import { ChannelSendError, HttpChannelSender } from "./channel-sender";

/** §36.8: ті самі фікстури проганяє .NET (SendContractTests). */
const ROOT = new URL("../../../shared/channel-contracts/", import.meta.url);
const NOW = new Date("2026-12-02T12:00:00Z");
const KEY = randomBytes(32);

interface Fixture {
  channel: { type: string; isActive: boolean; token: string | null };
  message: { to: string; text: string; lastInboundMinutesAgo: number | null };
  request: { method: string; url: string; headers: Record<string, string>; json: unknown } | null;
  response: { status: number; json: unknown } | null;
  expect: { outcome: "sent" | "permanent" | "transient"; externalMessageId?: string; code?: string; retryAfterSec?: number };
}

const names = readdirSync(new URL("send/", ROOT)).filter((f) => f.endsWith(".json"));

describe("send contract fixtures", () => {
  it("has the minimum set", () => expect(names.length).toBeGreaterThanOrEqual(12));

  it.each(names)("%s", async (name) => {
    const f = JSON.parse(readFileSync(new URL(`send/${name}`, ROOT), "utf8")) as Fixture;
    const row = {
      type: f.channel.type, is_active: f.channel.isActive, external_chat_id: f.message.to,
      credentials_encrypted: writeCredentials(KEY, f.channel.token ? { token: f.channel.token } : {}),
      last_inbound: f.message.lastInboundMinutesAgo === null ? null : new Date(NOW.getTime() - f.message.lastInboundMinutesAgo * 60_000),
    };
    const db = { tx: async (fn: (c: unknown) => unknown) => fn({ query: async () => ({ rows: [row] }) }) } as unknown as TenantDb;
    const calls: { url: string; init: RequestInit }[] = [];
    const http = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(f.response!.json), { status: f.response!.status });
    }) as unknown as typeof fetch;

    const sender = new HttpChannelSender(db, KEY, http, () => NOW);
    const msg = { id: "m1", text: f.message.text, actions: null } as unknown as StoredMessage;
    const result = await sender.send(msg).then(
      (receipt) => ({ outcome: "sent" as const, externalMessageId: receipt?.externalMessageId ?? undefined }),
      (e: unknown) => {
        const err = e as ChannelSendError;
        expect(err).toBeInstanceOf(ChannelSendError);
        if (f.channel.token) expect(err.message).not.toContain(f.channel.token);
        if (err.code) expect(isChannelErrorCode(err.code)).toBe(true);
        return {
          outcome: err.permanent ? ("permanent" as const) : ("transient" as const),
          code: err.code, retryAfterSec: err.extra.retryAfterSec,
        };
      },
    );

    expect(JSON.parse(JSON.stringify(result))).toEqual(f.expect);
    if (!f.request) {
      expect(calls).toEqual([]);
      return;
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe(f.request.method);
    expect(calls[0]!.url).toBe(f.request.url);
    const headers = new Headers(calls[0]!.init.headers);
    for (const [k, v] of Object.entries(f.request.headers)) expect(headers.get(k)).toBe(v);
    expect(headers.get("content-type")).toContain("application/json");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual(f.request.json);
  });
});

describe("channel capabilities mirror", () => {
  it("matches shared/channel-contracts/capabilities.json", () => {
    const shared = JSON.parse(readFileSync(new URL("capabilities.json", ROOT), "utf8"));
    expect(CHANNEL_CAPABILITIES).toEqual(shared);
  });

  it("unknown type has no capabilities", () => {
    expect(capabilitiesFor("toString")).toEqual(shared("widget"));
    function shared(t: string) { return CHANNEL_CAPABILITIES[t]; }
  });
});
