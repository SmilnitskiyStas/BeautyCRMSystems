using BeautyCrm.Infrastructure.Data;
using BeautyCrm.Infrastructure.Data.Tenancy;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Testcontainers.PostgreSql;

namespace BeautyCrm.Tests.Data;

/// <summary>
/// Міграція beauty_service_categories: RLS ENABLE+FORCE і політика, CHECK на color/name, унікальність (tenant_id, lower(name)), ізоляція tenant,
/// Down = DROP, Up -> Down -> Up. Без PostgreSQL пропускається (BEAUTY_TEST_REQUIRE_DB=1 - помилка).
/// </summary>
public sealed class ServiceCategoriesMigrationTests
{
    private const string Previous = "20261122090000_beauty_location_logo";

    [SkippableFact]
    public async Task up_creates_table_with_rls_constraints_and_down_drops()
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
        var db = $"beauty_svcc_{suffix}";
        var owner = $"beauty_svcc_owner_{suffix}";
        var password = Guid.NewGuid().ToString("N");
        try
        {
            await using (var admin = new NpgsqlConnection(adminCs))
            {
                await admin.OpenAsync();
                await Exec(admin, $"CREATE ROLE {owner} LOGIN PASSWORD '{password}' NOSUPERUSER NOBYPASSRLS");
                await Exec(admin, "DO $$ BEGIN CREATE ROLE beautycrm_catalog NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                await Exec(admin, $"GRANT beautycrm_catalog TO {owner} WITH INHERIT FALSE, SET TRUE");
                await Exec(admin, "DO $$ BEGIN CREATE ROLE beautycrm_audit_purge NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                await Exec(admin, $"GRANT beautycrm_audit_purge TO {owner} WITH INHERIT FALSE, SET TRUE");
                // ADR-024 (TASK-862): ops заздалегідь створює ролі глобальної ідентичності (CREATEROLE у мігратора немає)
                await Exec(admin, "DO $$ BEGIN CREATE ROLE beautycrm_identity NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                await Exec(admin, $"GRANT beautycrm_identity TO {owner} WITH INHERIT FALSE, SET TRUE");
                await Exec(admin, "DO $$ BEGIN CREATE ROLE beautycrm_identity_release NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
                await Exec(admin, $"GRANT beautycrm_identity_release TO {owner} WITH INHERIT FALSE, SET TRUE");
                await Exec(admin, $"CREATE DATABASE {db} OWNER {owner}");
            }
            string Cs(string user) => new NpgsqlConnectionStringBuilder(adminCs) { Database = db, Username = user, Password = password }.ConnectionString;

            var options = new DbContextOptionsBuilder<BeautyDbContext>();
            options.UseBeautyNpgsql(Cs(owner));
            await using var ctx = new BeautyDbContext(options.Options, new TenantContext());
            var migrator = ((IInfrastructure<IServiceProvider>)ctx.Database).Instance.GetService(typeof(IMigrator)) as IMigrator
                           ?? throw new InvalidOperationException("IMigrator not available");
            await migrator.MigrateAsync(Previous);
            await using var conn = new NpgsqlConnection(Cs(owner));
            await conn.OpenAsync();

            var tenant = Guid.NewGuid();
            var tenant2 = Guid.NewGuid();
            await Exec(conn, $"SELECT set_config('app.tenant_id', '{tenant}', false)");
            await Exec(conn, $"INSERT INTO tenants (id, name, slug) VALUES ('{tenant}', 'T', 't-{suffix}')");
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM information_schema.tables WHERE table_name = 'beauty_service_categories'"));

            await migrator.MigrateAsync();

            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM beauty_service_categories"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE relname = 'beauty_service_categories' AND relrowsecurity AND relforcerowsecurity"));
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_policies WHERE tablename = 'beauty_service_categories' AND policyname = 'tenant_isolation'"));

            static string Cat(Guid t, string name, string color) =>
                $"INSERT INTO beauty_service_categories (tenant_id, name, color) VALUES ('{t}', '{name}', '{color}')";

            await Exec(conn, Cat(tenant, "Hair", "hair"));
            await Rejects(conn, Cat(tenant, "HAIR", "rose"), "ux_beauty_service_categories_name"); // без урахування регістру
            await Rejects(conn, Cat(tenant, "Brows", "purple"), "ck_beauty_service_categories_color");
            await Rejects(conn, Cat(tenant, "   ", "hair"), "ck_beauty_service_categories_name");
            var tooLong = await Assert.ThrowsAsync<PostgresException>(() => Exec(conn, Cat(tenant, new string('x', 101), "hair"))); // varchar(100)
            Assert.Equal(PostgresErrorCodes.StringDataRightTruncation, tooLong.SqlState);
            foreach (var color in new[] { "nails", "face", "brows", "spa", "blue", "rose", "olive", "slate" })
                await Exec(conn, Cat(tenant, "c-" + color, color));

            // RLS: чужий tenant не бачить рядків і може мати ту саму назву; INSERT з чужим tenant_id відхиляється WITH CHECK
            await Exec(conn, $"SELECT set_config('app.tenant_id', '{tenant2}', false)");
            await Exec(conn, $"INSERT INTO tenants (id, name, slug) VALUES ('{tenant2}', 'T2', 't2-{suffix}')");
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM beauty_service_categories"));
            await Exec(conn, Cat(tenant2, "Hair", "blue"));
            var cross = await Assert.ThrowsAsync<PostgresException>(() => Exec(conn, Cat(tenant, "Spy", "hair")));
            Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, cross.SqlState);
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM beauty_service_categories"));
            await Exec(conn, $"SELECT set_config('app.tenant_id', '{tenant}', false)");
            Assert.Equal(9L, await Scalar(conn, "SELECT count(*) FROM beauty_service_categories"));

            // Down = DROP; Up -> Down -> Up
            await migrator.MigrateAsync(Previous);
            Assert.Equal(0L, await Scalar(conn, "SELECT count(*) FROM information_schema.tables WHERE table_name = 'beauty_service_categories'"));
            await migrator.MigrateAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT count(*) FROM pg_class WHERE relname = 'beauty_service_categories' AND relrowsecurity AND relforcerowsecurity"));
        }
        finally
        {
            try
            {
                await using var admin = new NpgsqlConnection(adminCs);
                await admin.OpenAsync();
                await Exec(admin, $"DROP DATABASE IF EXISTS {db} WITH (FORCE)");
                await Exec(admin, $"DROP ROLE IF EXISTS {owner}");
            }
            catch { /* прибирання best-effort */ }
            if (container is not null) await container.DisposeAsync();
        }
    }

    private static async Task Rejects(NpgsqlConnection conn, string sql, string constraint)
    {
        var ex = await Assert.ThrowsAsync<PostgresException>(() => Exec(conn, sql));
        Assert.Equal(constraint, ex.ConstraintName);
    }

    private static async Task Exec(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        await cmd.ExecuteNonQueryAsync();
    }

    private static async Task<long> Scalar(NpgsqlConnection conn, string sql)
    {
        await using var cmd = new NpgsqlCommand(sql, conn);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync());
    }
}
