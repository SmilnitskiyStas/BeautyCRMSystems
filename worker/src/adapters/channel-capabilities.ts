/**
 * Дзеркало `ChannelCapabilities.For(type)` (.NET) за типом з БД, контракт §36.1. Обидві таблиці звіряються з
 * `shared/channel-contracts/capabilities.json`; зміна значення лише разом із новим рядком контракту.
 */
export interface ChannelCapabilities {
  routing: "per_channel" | "meta_shared" | "none";
  externalAccountKind: string | null;
  connectable: boolean;
  inboxReply: boolean;
  aiAssistant: boolean;
  inlineButtons: boolean;
  replyKeyboard: boolean;
  contactRequest: boolean;
  locationRequest: boolean;
  commands: boolean;
  callbackAck: boolean;
  replyWindowHours: number | null;
  textLimit: { max: number; unit: "utf16" | "utf8_bytes" } | null;
  sendReceiptId: boolean;
}

const NONE: ChannelCapabilities = {
  routing: "none", externalAccountKind: null, connectable: false, inboxReply: false, aiAssistant: false,
  inlineButtons: false, replyKeyboard: false, contactRequest: false, locationRequest: false, commands: false, callbackAck: false,
  replyWindowHours: null, textLimit: null, sendReceiptId: false,
};

export const CHANNEL_CAPABILITIES: Readonly<Record<string, ChannelCapabilities>> = {
  telegram: {
    ...NONE, routing: "per_channel", externalAccountKind: "bot_id", connectable: true, inboxReply: true, aiAssistant: true,
    inlineButtons: true, replyKeyboard: true, contactRequest: true, locationRequest: true, commands: true, callbackAck: true,
    textLimit: { max: 4096, unit: "utf16" }, sendReceiptId: true,
  },
  instagram: {
    ...NONE, routing: "meta_shared", externalAccountKind: "ig_account_id", connectable: true, inboxReply: true,
    replyWindowHours: 24, textLimit: { max: 1000, unit: "utf8_bytes" }, sendReceiptId: true,
  },
  facebook: { ...NONE, routing: "meta_shared", externalAccountKind: "page_id", replyWindowHours: 24, textLimit: { max: 2000, unit: "utf16" } },
  whatsapp: { ...NONE, routing: "meta_shared", externalAccountKind: "phone_number_id", replyWindowHours: 24, textLimit: { max: 4096, unit: "utf16" } },
  viber: { ...NONE, routing: "per_channel", externalAccountKind: "viber_account_id", textLimit: { max: 7000, unit: "utf16" } },
  widget: NONE,
  email: NONE,
};

/** Невідомий тип - жодних можливостей. */
export const capabilitiesFor = (type: string): ChannelCapabilities =>
  Object.hasOwn(CHANNEL_CAPABILITIES, type) ? CHANNEL_CAPABILITIES[type]! : NONE;
