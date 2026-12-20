using System.Threading.RateLimiting;

namespace BeautyCrm.Api.Infrastructure;

/// <summary>
/// §36.4 п. 1: ліміт публічних webhook за IP клієнта (RemoteIpAddress уже з довіреного ланцюга Beauty:TrustedProxies).
/// Відповідь 429 rate_limited - спільний OnRejected з AuthSetup.
/// </summary>
public static class WebhookRateLimit
{
    public const string Policy = "webhooks";
    public const int DefaultPermitPerMinutePerIp = 600;

    public static IServiceCollection AddBeautyWebhookRateLimit(this IServiceCollection services, IConfiguration config)
    {
        var permit = Math.Max(1, config.GetValue("Webhooks:RateLimit:PermitPerMinutePerIp", DefaultPermitPerMinutePerIp));
        services.AddRateLimiter(o => o.AddPolicy(Policy, http => RateLimitPartition.GetFixedWindowLimiter(
            "webhooks:" + (http.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
            _ => new FixedWindowRateLimiterOptions { PermitLimit = permit, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })));
        return services;
    }
}
