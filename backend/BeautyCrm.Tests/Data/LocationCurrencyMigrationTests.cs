using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Tenancy;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Testcontainers.PostgreSql;

namespace BeautyCrm.Tests.Data;

/// <summary>
/// Міграція beauty_location_currency (ADR-030 §2.4, §37): колонка currency з дефолтом UAH для наявних закладів (без UPDATE під FORCE RLS),
/// whitelist CHECK, розширений CHECK замовлень, Down відмовляє при не-UAH даних, beautycrm_catalog колонку не бачить.
/// Без PostgreSQL пропускається (BEAUTY_TEST_REQUIRE_DB=1 - помилка).
/// </summary>
public sealed class LocationCurrencyMigrationTests
{
    private const string Previous = "20261202120400_beauty_channel_connections";

    [SkippableFact]
    public async Task up_adds_currency_with_uk_default_whitelist_checks_and_down_refuses_non_uah_data()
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
        var db = $"beauty_cur_{suffix}";
        var owner = $"beauty_cur_owner_{suffix}";
        var password = Guid.NewGuid().ToString("N");
        try
        {
            await using (var admin = new NpgsqlConnection(adminCs))
            {
                await admin.OpenAsync();
                await Exec(admin, $"CREATE ROLE {owner} LOGIN PASSWORD '{password}' NOSUPERUSER NOBYPASSRLS");
                foreach (var r in new[] { "beautycrm_catalog", "beautycrm_audit_purge", "beautycrm_identity", "beautycrm_identity_release" })
                {
                    await Exec(admin, $"DO $$ BEGIN CREATE ROLE {r} NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                    await Exec(admin, $"GRANT {r} TO {owner} WITH INHERIT FALSE, SET TRUE");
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
            await using var conn = new NpgsqlConnection(ownerCs);
            await conn.OpenAsync();

            // ---- дані "до міграції": заклад у двох tenant ----
            var tenantA = Guid.NewGuid();
            var tenantB = Guid.NewGuid();
            foreach (var t in new[] { tenantA, tenantB })
            {
                await Ctx(conn, t);
                await Exec(conn, $"INSERT INTO tenants (id, name, slug) VALUES ('{t}', 'T', 'cur-{t:N}')");
            }
            await Ctx(conn, tenantA);
            var locA = await Id(conn, $"INSERT INTO beauty_locations (tenant_id, name, timezone, is_active) VALUES ('{tenantA}', 'A', 'Europe/Kyiv', true) RETURNING id");
            await Ctx(conn, tenantB);
            await Id(conn, $"INSERT INTO beauty_locations (tenant_id, name, timezone, is_active) VALUES ('{tenantB}', 'B', 'Europe/Kyiv', true) RETURNING id");
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'beauty_locations' AND column_name = 'currency'"));

            // ---- Up роллю-власником без app.tenant_id під FORCE RLS ----
            await migrator.MigrateAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'beauty_locations' AND column_name = 'currency' AND data_type = 'character' AND character_maximum_length = 3 AND is_nullable = 'NO' AND column_default LIKE '%UAH%'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.beauty_locations') AND relrowsecurity AND relforcerowsecurity"));
            await Ctx(conn, tenantA);
            Assert.Equal(1L, await Scalar(conn, $"SELECT count(*) FROM beauty_locations WHERE id = '{locA}' AND currency = 'UAH'"));
            await Ctx(conn, tenantB);
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM beauty_locations WHERE currency = 'UAH'"));
            await Ctx(conn, Guid.NewGuid()); // інший tenant закладів (і їхньої валюти) не бачить
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM beauty_locations"));

            // ---- whitelist CHECK: EUR, нижній регістр, порожнє відхилені; PLN дозволено ----
            await Ctx(conn, tenantA);
            foreach (var bad in new[] { "EUR", "pln", "XXX" })
                await Rejects(conn, $"UPDATE beauty_locations SET currency = '{bad}' WHERE id = '{locA}'", "ck_beauty_locations_currency");
            await Rejects(conn, $"UPDATE beauty_locations SET currency = NULL WHERE id = '{locA}'", "null value");
            await Exec(conn, $"UPDATE beauty_locations SET currency = 'PLN' WHERE id = '{locA}'");
            Assert.Equal(1L, await Scalar(conn, $"SELECT count(*) FROM beauty_locations WHERE id = '{locA}' AND currency = 'PLN'"));
            // дефолт БД для нового закладу без поля
            var locA2 = await Id(conn, $"INSERT INTO beauty_locations (tenant_id, name, timezone, is_active) VALUES ('{tenantA}', 'A2', 'Europe/Kyiv', true) RETURNING id");
            Assert.Equal(1L, await Scalar(conn, $"SELECT count(*) FROM beauty_locations WHERE id = '{locA2}' AND currency = 'UAH'"));

            // ---- beauty_product_orders: CHECK приймає PLN і UAH, відхиляє інше ----
            var seq = 0;
            string Ord(string currency)
            {
                seq++;
                return "INSERT INTO beauty_product_orders (tenant_id, location_id, order_number, public_token_hash, idempotency_key_hash, idempotency_request_hash, source, guest_name, guest_phone, total_amount, currency, reservation_expires_at) " +
                       $"VALUES ('{tenantA}', '{locA}', {seq}, '{$"t{seq}".PadLeft(64, '0')}', '{$"i{seq}".PadLeft(64, '0')}', '{new string('r', 64)}', 'web', 'Ірина', '+380501234567', 100, '{currency}', now() + interval '15 minutes') RETURNING id";
            }
            await Rejects(conn, Ord("USD"), "ck_beauty_product_orders_currency");
            await Rejects(conn, Ord("EUR"), "ck_beauty_product_orders_currency");
            await Id(conn, Ord("UAH"));
            var plnOrder = await Id(conn, Ord("PLN"));

            // ---- Down відмовляє: PLN-замовлення (заклади UAH) ----
            await Exec(conn, $"UPDATE beauty_locations SET currency = 'UAH' WHERE id = '{locA}'");
            var ex1 = await Assert.ThrowsAnyAsync<Exception>(() => migrator.MigrateAsync(Previous));
            Assert.Contains("currency other than UAH", ex1.ToString());
            // ---- Down відмовляє: PLN-заклад (замовлення вже немає) ----
            await Exec(conn, $"DELETE FROM beauty_product_orders WHERE id = '{plnOrder}'");
            await Exec(conn, $"UPDATE beauty_locations SET currency = 'PLN' WHERE id = '{locA}'");
            var ex2 = await Assert.ThrowsAnyAsync<Exception>(() => migrator.MigrateAsync(Previous));
            Assert.Contains("currency other than UAH", ex2.ToString());
            // відмова нічого не змінила
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'beauty_locations' AND column_name = 'currency'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.beauty_locations') AND relforcerowsecurity"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.beauty_product_orders') AND relforcerowsecurity"));

            // ---- Down проходить без не-UAH даних (PLN-заклад ще у tenant A; PLN-заклади іншого tenant теж блокують - перевіряємо через tenant B) ----
            await Ctx(conn, tenantB);
            await Exec(conn, "UPDATE beauty_locations SET currency = 'PLN'");
            await Ctx(conn, tenantA);
            await Exec(conn, $"UPDATE beauty_locations SET currency = 'UAH' WHERE id = '{locA}'");
            var ex3 = await Assert.ThrowsAnyAsync<Exception>(() => migrator.MigrateAsync(Previous)); // PLN лише в tenant B, а міграція ідe без tenant-контексту
            Assert.Contains("currency other than UAH", ex3.ToString());
            await Ctx(conn, tenantB);
            await Exec(conn, "UPDATE beauty_locations SET currency = 'UAH'");

            await migrator.MigrateAsync(Previous);
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'beauty_locations' AND column_name = 'currency'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_constraint WHERE conname = 'ck_beauty_product_orders_currency' AND pg_get_constraintdef(oid) LIKE '%= ''UAH''%'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.beauty_locations') AND relforcerowsecurity"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.beauty_product_orders') AND relforcerowsecurity"));

            // ---- Up знову: дані на місці, дефолт UAH ----
            await migrator.MigrateAsync();
            await Ctx(conn, tenantA);
            Assert.Equal(2L, await Scalar(conn, "SELECT count(*) FROM beauty_locations WHERE currency = 'UAH'"));

            // ---- beautycrm_catalog: колонкові GRANT без currency (§37.2) ----
            await Exec(conn, "SET ROLE beautycrm_catalog");
            try
            {
                var ex = await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn, "SELECT count(*) FROM beauty_locations WHERE currency = 'UAH'"));
                Assert.Equal("42501", ex.SqlState);
                ex = await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn, "SELECT count(currency) FROM beauty_locations"));
                Assert.Equal("42501", ex.SqlState);
                await Scalar(conn, "SELECT count(id) FROM beauty_locations"); // контроль: дозволені колонки читаються
            }
            finally
            {
                await Exec(conn, "RESET ROLE");
            }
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

    private static Task Ctx(NpgsqlConnection conn, Guid tenant) => Exec(conn, $"SELECT set_config('app.tenant_id', '{tenant}', false)");

    private static async Task Rejects(NpgsqlConnection conn, string sql, string expected)
    {
        var ex = await Assert.ThrowsAsync<PostgresException>(async () => await Exec(conn, sql));
        Assert.True(ex.MessageText.Contains(expected) || (ex.ConstraintName ?? "").Contains(expected), $"{expected}: {ex.MessageText}");
    }

    private static async Task Exec(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<Guid> Id(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        return (Guid)(await cmd.ExecuteScalarAsync())!;
    }

    private static async Task<long> Scalar(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        return (long)(await cmd.ExecuteScalarAsync())!;
    }
}
