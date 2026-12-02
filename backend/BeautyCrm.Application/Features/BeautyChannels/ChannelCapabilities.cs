namespace BeautyCrm.Application.Features.BeautyChannels;

/// <param name="Unit"><c>utf16</c> | <c>utf8_bytes</c>.</param>
public sealed record ChannelTextLimit(int Max, string Unit)
{
    public const string Utf16 = "utf16";
    public const string Utf8Bytes = "utf8_bytes";
}

/// <summary>
/// Можливості каналу за типом з БД (beauty_channels.type), контракт §36.1. Дзеркало - shared/channel-contracts/capabilities.json
/// (і channel-capabilities.ts у worker). Зміна значення - лише разом із новим рядком контракту.
/// </summary>
public sealed record ChannelCapabilities(
    string Routing, string? ExternalAccountKind, bool Connectable, bool InboxReply, bool AiAssistant,
    bool InlineButtons, bool ReplyKeyboard, bool ContactRequest, bool LocationRequest, bool Commands, bool CallbackAck,
    int? ReplyWindowHours, ChannelTextLimit? TextLimit, bool SendReceiptId)
{
    private const string PerChannel = "per_channel", MetaShared = "meta_shared", NoRouting = "none";

    private static readonly ChannelCapabilities None =
        new(NoRouting, null, false, false, false, false, false, false, false, false, false, null, null, false);

    private static readonly ChannelCapabilities Telegram =
        new(PerChannel, "bot_id", true, true, true, true, true, true, true, true, true, null, new(4096, ChannelTextLimit.Utf16), true);

    private static readonly ChannelCapabilities Instagram = None with
    {
        Routing = MetaShared, ExternalAccountKind = "ig_account_id", Connectable = true, InboxReply = true,
        ReplyWindowHours = 24, TextLimit = new(1000, ChannelTextLimit.Utf8Bytes), SendReceiptId = true,
    };

    private static readonly ChannelCapabilities Facebook = None with
    {
        Routing = MetaShared, ExternalAccountKind = "page_id", ReplyWindowHours = 24, TextLimit = new(2000, ChannelTextLimit.Utf16),
    };

    private static readonly ChannelCapabilities WhatsApp = None with
    {
        Routing = MetaShared, ExternalAccountKind = "phone_number_id", ReplyWindowHours = 24, TextLimit = new(4096, ChannelTextLimit.Utf16),
    };

    private static readonly ChannelCapabilities Viber = None with
    {
        Routing = PerChannel, ExternalAccountKind = "viber_account_id", TextLimit = new(7000, ChannelTextLimit.Utf16),
    };

    /// <summary>Невідомий тип (а також widget, email) - жодних можливостей.</summary>
    public static ChannelCapabilities For(string type) => type switch
    {
        "telegram" => Telegram,
        "instagram" => Instagram,
        "facebook" => Facebook,
        "whatsapp" => WhatsApp,
        "viber" => Viber,
        _ => None,
    };
}
