using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Tenancy;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Testcontainers.PostgreSql;

namespace BeautyCrm.Tests.Data;

/// <summary>
/// Міграція beauty_channel_connections (§36.2): Up на БД з наявними каналами роллю-власником під FORCE RLS,
/// глобальна унікальність між tenant, Up→Down→Up. Без PostgreSQL пропускається (BEAUTY_TEST_REQUIRE_DB=1 - помилка).
/// </summary>
public sealed class ChannelConnectionsMigrationTests
{
    private const string Previous = "20261201192424_beauty_conversation_language";

    private const string NewObjects = @"
        SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (
                    (table_name = 'beauty_channels' AND column_name IN ('external_account_id', 'external_account_label',
                        'external_account_verified_at', 'last_inbound_at', 'last_error', 'last_error_at'))
                    OR (table_name = 'beauty_conversations' AND column_name = 'contact_display_name')))
             + (SELECT count(*) FROM pg_indexes WHERE indexname IN ('ux_beauty_channels_type_external_account', 'ix_beauty_messages_last_inbound'))
             + (SELECT count(*) FROM pg_policies WHERE tablename = 'beauty_channels' AND policyname = 'channel_external_lookup')";

    [SkippableFact]
    public async Task up_is_additive_over_existing_channels_and_reversible()
    {
        var requireDb = Environment.GetEnvironmentVariable("BEAUTY_TEST_REQUIRE_DB") == "1";
        PostgreSqlContainer? container = null;
        string adminCs;
        try
        {
            var external = Environment.GetEnvironmentVariable("BEAUTY_TEST_PG_ADMIN");
            if (string.IsNullOrWhiteSpace(external))
            {
                container = new PostgreSqlBuilder("postgres:16-alpine").Build();
                await container.StartAsync();
                adminCs = container.GetConnectionString();
            }
            else adminCs = external;
        }
        catch (Exception ex) when (!requireDb)
        {
            Skip.If(true, $"No PostgreSQL: {ex.GetType().Name}");
            return;
        }

        var suffix = Guid.NewGuid().ToString("N")[..10];
        var db = $"beauty_chconn_{suffix}";
        var owner = $"beauty_chconn_owner_{suffix}";
        var password = Guid.NewGuid().ToString("N");
        try
        {
            await using (var admin = new NpgsqlConnection(adminCs))
            {
                await admin.OpenAsync();
                await Exec(admin, $"CREATE ROLE {owner} LOGIN PASSWORD '{password}' NOSUPERUSER NOBYPASSRLS");
                // ADR-022 / ADR-024: ops заздалегідь створює службові ролі (CREATEROLE у мігратора немає)
                foreach (var role in new[] { "beautycrm_catalog", "beautycrm_audit_purge", "beautycrm_identity", "beautycrm_identity_release" })
                {
                    await Exec(admin, $"DO $$ BEGIN CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                    await Exec(admin, $"GRANT {role} TO {owner} WITH INHERIT FALSE, SET TRUE");
                }
                await Exec(admin, $"CREATE DATABASE {db} OWNER {owner}");
            }
            var ownerCs = new NpgsqlConnectionStringBuilder(adminCs) { Database = db, Username = owner, Password = password }.ConnectionString;

            var options = new DbContextOptionsBuilder<BeautyDbContext>();
            options.UseBeautyNpgsql(ownerCs);
            await using var ctx = new BeautyDbContext(options.Options, new TenantContext());
            var migrator = ((IInfrastructure<IServiceProvider>)ctx.Database).Instance.GetService(typeof(IMigrator)) as IMigrator
                           ?? throw new InvalidOperationException("IMigrator not available");
            await migrator.MigrateAsync(Previous);

            // ---- дані "до міграції": по каналу того самого типу у двох tenant ----
            await using var conn = new NpgsqlConnection(ownerCs);
            await conn.OpenAsync();
            var tenants = new[] { Guid.NewGuid(), Guid.NewGuid() };
            foreach (var tenant in tenants)
            {
                await Use(conn, tenant);
                await Exec(conn, $"INSERT INTO tenants (id, name, slug) VALUES ('{tenant}', 'T', 'cc-{tenant:N}')");
                await Exec(conn, $"INSERT INTO beauty_channels (tenant_id, type, name, is_active) VALUES ('{tenant}', 'instagram', 'ig', true)");
            }

            // ---- Up: наявні рядки лишаються з NULL ----
            await migrator.MigrateAsync();
            foreach (var tenant in tenants)
            {
                await Use(conn, tenant);
                Assert.Equal(1L, await Scalar(conn, @"SELECT count(*) FROM beauty_channels WHERE external_account_id IS NULL
                    AND external_account_label IS NULL AND external_account_verified_at IS NULL
                    AND last_inbound_at IS NULL AND last_error IS NULL AND last_error_at IS NULL"));
            }
            Assert.Equal(10L, await Scalar(conn, NewObjects));

            // ---- друга прив'язка того самого (type, id) в іншому tenant - 23505, хоч рядок першого і невидимий ----
            await Use(conn, tenants[0]);
            await Exec(conn, "UPDATE beauty_channels SET external_account_id = '17841400000000001'");
            await Use(conn, tenants[1]);
            var duplicate = await Assert.ThrowsAsync<PostgresException>(() =>
                Exec(conn, "UPDATE beauty_channels SET external_account_id = '17841400000000001'"));
            Assert.Equal(PostgresErrorCodes.UniqueViolation, duplicate.SqlState);
            Assert.Equal("ux_beauty_channels_type_external_account", duplicate.ConstraintName);

            // ---- Down прибирає все нове, FORCE на місці; повторний Up ----
            await migrator.MigrateAsync(Previous);
            Assert.Equal(0L, await Scalar(conn, NewObjects));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM beauty_channels"));
            await migrator.MigrateAsync();
            Assert.Equal(10L, await Scalar(conn, NewObjects));
            Assert.Equal(3L, await Scalar(conn, @"SELECT count(*) FROM pg_class WHERE relrowsecurity AND relforcerowsecurity
                AND oid IN (to_regclass('public.beauty_channels'), to_regclass('public.beauty_conversations'), to_regclass('public.beauty_messages'))"));
        }
        finally
        {
            NpgsqlConnection.ClearAllPools();
            if (container is not null) await container.DisposeAsync();
            else
            {
                await using var admin = new NpgsqlConnection(adminCs);
                await admin.OpenAsync();
                await Exec(admin, $"DROP DATABASE IF EXISTS {db} WITH (FORCE)");
                await Exec(admin, $"DROP ROLE IF EXISTS {owner}");
            }
        }
    }

    private static Task Use(NpgsqlConnection conn, Guid tenant) => Exec(conn, $"SELECT set_config('app.tenant_id', '{tenant}', false)");

    private static async Task Exec(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<long> Scalar(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        return (long)(await cmd.ExecuteScalarAsync())!;
    }
}
