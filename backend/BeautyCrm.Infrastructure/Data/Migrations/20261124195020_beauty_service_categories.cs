using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BeautyCrm.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class beauty_service_categories : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "beauty_service_categories",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false, defaultValueSql: "gen_random_uuid()"),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    color = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    tenant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()"),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_beauty_service_categories", x => x.id);
                    table.UniqueConstraint("ak_beauty_service_categories_tenant_id_id", x => new { x.tenant_id, x.id });
                    table.CheckConstraint("ck_beauty_service_categories_color", "color IN ('hair', 'nails', 'face', 'brows', 'spa', 'blue', 'rose', 'olive', 'slate')");
                    table.CheckConstraint("ck_beauty_service_categories_name", "char_length(btrim(name)) BETWEEN 1 AND 100");
                });

            // Унікальне ім'я без урахування регістру в межах tenant; не виражається в моделі EF
            migrationBuilder.Sql("CREATE UNIQUE INDEX ux_beauty_service_categories_name ON beauty_service_categories (tenant_id, lower(name));");

            // RLS (ENABLE + FORCE, fail-closed без app.tenant_id, ADR-002)
            migrationBuilder.Sql("ALTER TABLE beauty_service_categories ENABLE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("ALTER TABLE beauty_service_categories FORCE ROW LEVEL SECURITY;");
            migrationBuilder.Sql(@"
                CREATE POLICY tenant_isolation ON beauty_service_categories
                    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
                    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);");

            // GRANT (не в міграції): app-роль покрита ALL TABLES у scripts/dev/setup-db.ps1 і deploy/staging/db/grants.sql.

            migrationBuilder.Sql(@"
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_class WHERE oid = to_regclass('public.beauty_service_categories') AND relrowsecurity AND relforcerowsecurity
    ) THEN
        RAISE EXCEPTION 'FORCE ROW LEVEL SECURITY is not enabled on beauty_service_categories';
    END IF;
END
$$;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "beauty_service_categories");
        }
    }
}
