using BeautyCrm.Infrastructure.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace BeautyCrm.Tests.Data;

/// <summary>
/// §36.2 / §36.4 (ADR-029): політика channel_external_lookup відкриває лише рядок з точним (type, external_account_id),
/// лише на читання; глобальна унікальність і CHECK нових колонок. Роль app - NOSUPERUSER NOBYPASSRLS.
/// </summary>
public sealed class ChannelConnectionsRlsTests : IClassFixture<PostgresRlsFixture>
{
    private readonly PostgresRlsFixture _db;

    public ChannelConnectionsRlsTests(PostgresRlsFixture db) => _db = db;

    private void SkipIfNoDb() => Skip.If(_db.SkipReason is not null, _db.SkipReason);

    private sealed record Seed(Guid TenantId, Guid ChannelId, Guid ConversationId, string ExternalId);

    private async Task<Seed> SeedTenantAsync()
    {
        var tenantId = Guid.NewGuid();
        await using (var admin = new NpgsqlConnection(_db.AdminConnectionString))
        {
            await admin.OpenAsync();
            await Exec(admin, null, $"INSERT INTO tenants (id, name, slug) VALUES ('{tenantId}', 'T', 'cc-{tenantId:N}')");
        }

        var externalId = $"acc_{tenantId:N}";
        await using var ctx = _db.CreateContext(tenantId);
        var channel = new Channel
        {
            Type = ChannelType.Instagram, Name = "ig", ExternalAccountId = externalId, ExternalAccountLabel = "@salon",
            ExternalAccountVerifiedAt = DateTimeOffset.UtcNow,
        };
        ctx.Add(channel);
        await ctx.SaveChangesAsync();
        var conv = new Conversation { ChannelId = channel.Id, ExternalChatId = "1", ContactDisplayName = "Олена" };
        ctx.Add(conv);
        await ctx.SaveChangesAsync();
        ctx.Add(new Message { ConversationId = conv.Id, Direction = MessageDirection.Inbound, SenderType = MessageSenderType.Client, Body = "m" });
        await ctx.SaveChangesAsync();
        return new Seed(tenantId, channel.Id, conv.Id, externalId);
    }

    /// <summary>З'єднання app-ролі з транзакцією; GUC лише транзакційні (set_config(..., true)).</summary>
    private async Task<(NpgsqlConnection Conn, NpgsqlTransaction Tx)> BeginAsync(string? type = null, string? externalId = null, Guid? tenant = null)
    {
        var conn = new NpgsqlConnection(_db.AppConnectionString);
        await conn.OpenAsync();
        var tx = await conn.BeginTransactionAsync();
        foreach (var (name, value) in new[]
                 {
                     ("app.tenant_id", tenant?.ToString()), ("app.channel_lookup_type", type), ("app.channel_lookup_external_id", externalId),
                 })
        {
            if (value is null) continue;
            await using var set = new NpgsqlCommand("SELECT set_config(@n, @v, true)", conn, tx);
            set.Parameters.AddWithValue("n", name);
            set.Parameters.AddWithValue("v", value);
            await set.ExecuteNonQueryAsync();
        }
        return (conn, tx);
    }

    private async Task<List<Guid>> VisibleChannelsAsync(string? type = null, string? externalId = null, Guid? tenant = null)
    {
        var (conn, tx) = await BeginAsync(type, externalId, tenant);
        await using var _ = conn;
        return await Ids(conn, tx, "SELECT id FROM beauty_channels");
    }

    [SkippableFact]
    public async Task tenant_without_lookup_guc_does_not_see_other_channel()
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();
        var b = await SeedTenantAsync();

        Assert.Equal(new[] { a.ChannelId }, await VisibleChannelsAsync(tenant: a.TenantId));
        Assert.DoesNotContain(b.ChannelId, await VisibleChannelsAsync(tenant: a.TenantId));
        Assert.Empty(await VisibleChannelsAsync());
    }

    [SkippableFact]
    public async Task lookup_guc_opens_exactly_one_channel_row_and_nothing_else()
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();
        await SeedTenantAsync();

        var (conn, tx) = await BeginAsync("instagram", a.ExternalId);
        await using (conn)
        {
            Assert.Equal(new[] { a.ChannelId }, await Ids(conn, tx, "SELECT id FROM beauty_channels"));
            Assert.Empty(await Ids(conn, tx, "SELECT id FROM beauty_conversations"));
            Assert.Empty(await Ids(conn, tx, "SELECT id FROM beauty_messages"));
            await tx.CommitAsync();
            // set_config(..., true): після транзакції на тому самому з'єднанні рядок знову невидимий
            Assert.Empty(await Ids(conn, null, "SELECT id FROM beauty_channels"));
        }
    }

    [SkippableFact]
    public async Task lookup_requires_both_values_to_match_exactly()
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();

        foreach (var (type, id) in new (string?, string?)[]
                 {
                     ("instagram", null), (null, a.ExternalId), ("", a.ExternalId), ("instagram", ""), ("telegram", a.ExternalId),
                     ("instagram", "%"), ("%", a.ExternalId), ("instagram", a.ExternalId[..^1]), ("instagram", a.ExternalId.ToUpperInvariant()),
                 })
        {
            Assert.Empty(await VisibleChannelsAsync(type, id));
        }
    }

    [SkippableFact]
    public async Task lookup_guc_never_allows_writes()
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();
        var b = await SeedTenantAsync();

        // без tenant і під чужим tenant: рядок B читається, але не змінюється, не блокується і не видаляється
        foreach (var tenant in new Guid?[] { null, a.TenantId })
        {
            var (conn, tx) = await BeginAsync("instagram", b.ExternalId, tenant);
            await using var _ = conn;
            Assert.Contains(b.ChannelId, await Ids(conn, tx, "SELECT id FROM beauty_channels"));
            Assert.Equal(0, await Exec(conn, tx, $"UPDATE beauty_channels SET name = 'x', is_active = false WHERE id = '{b.ChannelId}'"));
            Assert.Equal(0, await Exec(conn, tx, $"DELETE FROM beauty_channels WHERE id = '{b.ChannelId}'"));
            Assert.Empty(await Ids(conn, tx, $"SELECT id FROM beauty_channels WHERE id = '{b.ChannelId}' FOR UPDATE"));

            var insert = await Assert.ThrowsAsync<PostgresException>(() => Exec(conn, tx,
                $"INSERT INTO beauty_channels (tenant_id, type, name, is_active) VALUES ('{b.TenantId}', 'instagram', 'x', true)"));
            Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, insert.SqlState);
        }

        await using var ctx = _db.CreateContext(b.TenantId);
        var channel = await ctx.Channels.SingleAsync();
        Assert.Equal(("ig", true, "@salon"), (channel.Name, channel.IsActive, channel.ExternalAccountLabel));
    }

    [SkippableFact]
    public async Task external_account_is_unique_across_tenants_per_type()
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();
        var b = await SeedTenantAsync();

        await using var ctx = _db.CreateContext(b.TenantId);
        // той самий id в іншому типі дозволений
        ctx.Add(new Channel { Type = ChannelType.Facebook, Name = "fb", ExternalAccountId = a.ExternalId });
        await ctx.SaveChangesAsync();
        // неактивний канал так само займає акаунт
        ctx.Add(new Channel { Type = ChannelType.Instagram, Name = "dup", ExternalAccountId = a.ExternalId, IsActive = false });
        var ex = await Assert.ThrowsAsync<DbUpdateException>(() => ctx.SaveChangesAsync());
        var pg = Assert.IsType<PostgresException>(ex.InnerException);
        Assert.Equal(PostgresErrorCodes.UniqueViolation, pg.SqlState);
        Assert.Equal("ux_beauty_channels_type_external_account", pg.ConstraintName);
    }

    [SkippableTheory]
    [InlineData("beauty_channels", "external_account_id = 'has space'", "ck_beauty_channels_external_account_id")]
    [InlineData("beauty_channels", "external_account_id = ''", "ck_beauty_channels_external_account_id")]
    [InlineData("beauty_channels", "last_error = 'Bad token!', last_error_at = now()", "ck_beauty_channels_last_error")]
    [InlineData("beauty_channels", "last_error = 'token_invalid'", "ck_beauty_channels_last_error_at")]
    [InlineData("beauty_channels", "last_error_at = now()", "ck_beauty_channels_last_error_at")]
    [InlineData("beauty_conversations", "contact_display_name = ''", "ck_beauty_conversations_contact_display_name")]
    [InlineData("beauty_conversations", "contact_display_name = repeat('я', 61)", "ck_beauty_conversations_contact_display_name")]
    public async Task check_constraints_reject_invalid_values(string table, string set, string constraint)
    {
        SkipIfNoDb();
        var a = await SeedTenantAsync();

        var (conn, tx) = await BeginAsync(tenant: a.TenantId);
        await using var _ = conn;
        var ex = await Assert.ThrowsAsync<PostgresException>(() => Exec(conn, tx, $"UPDATE {table} SET {set}"));
        Assert.Equal(constraint, ex.ConstraintName);
    }

    [SkippableFact]
    public async Task policy_is_select_only_and_last_inbound_index_is_partial()
    {
        SkipIfNoDb();
        await using var conn = new NpgsqlConnection(_db.AdminConnectionString);
        await conn.OpenAsync();
        await using var cmd = new NpgsqlCommand(
            @"SELECT (SELECT cmd || ' ' || permissive FROM pg_policies WHERE tablename = 'beauty_channels' AND policyname = 'channel_external_lookup'),
                     (SELECT indexdef FROM pg_indexes WHERE indexname = 'ix_beauty_messages_last_inbound')", conn);
        await using var reader = await cmd.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        Assert.Equal("SELECT PERMISSIVE", reader.GetString(0));
        Assert.Contains("(tenant_id, conversation_id, sent_at DESC)", reader.GetString(1));
        Assert.Contains("WHERE", reader.GetString(1));
        Assert.Contains("'inbound'", reader.GetString(1));
    }

    private static async Task<int> Exec(NpgsqlConnection conn, NpgsqlTransaction? tx, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        return await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<List<Guid>> Ids(NpgsqlConnection conn, NpgsqlTransaction? tx, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        await using var reader = await cmd.ExecuteReaderAsync();
        var ids = new List<Guid>();
        while (await reader.ReadAsync()) ids.Add(reader.GetGuid(0));
        return ids;
    }
}
