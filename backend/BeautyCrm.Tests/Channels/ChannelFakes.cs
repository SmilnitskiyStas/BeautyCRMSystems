using BeautyCrm.Application.Features.BeautyChannels;
using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Beauty;
using BeautyCrm.Infrastructure.Integrations.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BeautyCrm.Tests.Channels;

/// <summary>whoami без мережі: за замовчуванням кожен виклик дає новий акаунт (тести не конфліктують між собою).</summary>
internal sealed class FakeAccountVerifier(Func<string, string, ChannelVerifyResult>? result = null) : IChannelAccountVerifier
{
    public int Calls;

    public Task<ChannelVerifyResult> VerifyAsync(string type, string token, CancellationToken ct)
    {
        Interlocked.Increment(ref Calls);
        return Task.FromResult(result?.Invoke(type, token)
            ?? ChannelVerifyResult.Ok(new ChannelAccount($"fake_{Guid.NewGuid():N}", "@fake")));
    }
}

internal sealed class FakeWebhookRegistrar(bool? outcome = null) : IChannelWebhookRegistrar
{
    public List<Guid> Calls = [];

    public Task<bool?> RegisterTelegramAsync(Guid channelId, CancellationToken ct)
    {
        Calls.Add(channelId);
        return Task.FromResult(outcome);
    }

    public List<Guid> InstagramCalls = [];

    public Task<bool?> SubscribeInstagramAsync(Guid channelId, CancellationToken ct)
    {
        InstagramCalls.Add(channelId);
        return Task.FromResult(outcome);
    }
}

internal static class StoredChannelSecrets
{
    /// <summary>Секрет webhook генерує лише сервер, тож тест читає його з БД.</summary>
    public static async Task<string> WebhookSecretAsync(IServiceProvider services, Data.PostgresRlsFixture db, Guid tenantId, Guid channelId)
    {
        await using var ctx = db.CreateContext(tenantId);
        var encrypted = await ctx.Channels.AsNoTracking().Where(c => c.Id == channelId).Select(c => c.CredentialsEncrypted).SingleAsync();
        return ChannelSecrets.Read(services.GetRequiredService<ISecretProtector>(), encrypted).WebhookSecret!;
    }
}
