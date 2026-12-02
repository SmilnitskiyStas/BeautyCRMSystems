namespace BeautyCrm.Application.Features.BeautyChannels;

/// <summary>Акаунт у провайдера, виведений із токена (§36.3). Label - лише для показу.</summary>
public sealed record ChannelAccount(string Id, string? Label);

public enum ChannelVerifyStatus { Ok, TokenInvalid, Unavailable }

public sealed record ChannelVerifyResult(ChannelVerifyStatus Status, ChannelAccount? Account = null)
{
    public static ChannelVerifyResult Ok(ChannelAccount account) => new(ChannelVerifyStatus.Ok, account);
    public static readonly ChannelVerifyResult TokenInvalid = new(ChannelVerifyStatus.TokenInvalid);
    public static readonly ChannelVerifyResult Unavailable = new(ChannelVerifyStatus.Unavailable);
}

/// <summary>"whoami" провайдера за токеном салону (ADR-029 §2.3). Не кидає (крім скасування викликачем) і не логує токен.</summary>
public interface IChannelAccountVerifier
{
    Task<ChannelVerifyResult> VerifyAsync(string type, string token, CancellationToken ct);
}

/// <summary>Увімкнення доставки подій у провайдера (Telegram setWebhook, Instagram subscribed_apps), best-effort.</summary>
public interface IChannelWebhookRegistrar
{
    /// <returns>null - не налаштовано (нічого не викликалось); true - успіх; false - збій.</returns>
    Task<bool?> RegisterTelegramAsync(Guid channelId, CancellationToken ct);

    /// <summary>Підписка Instagram-акаунта на події застосунку (поле messages).</summary>
    /// <returns>null - не налаштовано (mock); true - успіх; false - збій.</returns>
    Task<bool?> SubscribeInstagramAsync(Guid channelId, CancellationToken ct);
}

/// <summary>Акаунт уже прив'язаний до іншого каналу платформи (ux_beauty_channels_type_external_account). Tenant не розкривається.</summary>
public sealed class ExternalAccountInUseException : Exception
{
    public ExternalAccountInUseException() : base("External account is already connected.") { }
}

/// <summary>Коди beauty_channels.last_error (§36.3).</summary>
public static class ChannelLastErrors
{
    public const string TokenInvalid = "token_invalid";
    public const string TokenMissing = "token_missing";
    public const string TelegramSetWebhookFailed = "telegram_set_webhook_failed";
    public const string InstagramSubscribeFailed = "instagram_subscribe_failed";
}
