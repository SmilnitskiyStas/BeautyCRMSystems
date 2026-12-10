using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BeautyCrm.Infrastructure.Data.Migrations
{
    /// <summary>
    /// ADR-030 §2.4, контракт §37.1: валюта закладу (whitelist UAH/PLN) і розширення CHECK валюти замовлень товарів.
    /// Адитивна: ADD COLUMN ... DEFAULT 'UAH' (PG11+ без перезапису таблиці), наявні заклади стають UAH без UPDATE,
    /// тож FORCE RLS на beauty_locations не заважає. Нових таблиць, політик і GRANT немає; beautycrm_catalog має лише
    /// колонкові GRANT на beauty_locations, тож колонку currency не бачить.
    /// </summary>
    public partial class beauty_location_currency : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Ідемпотентно: повторний запуск (ручне часткове застосування) нічого не ламає.
            migrationBuilder.Sql("""
                ALTER TABLE beauty_locations ADD COLUMN IF NOT EXISTS currency character(3) NOT NULL DEFAULT 'UAH';
                ALTER TABLE beauty_locations DROP CONSTRAINT IF EXISTS ck_beauty_locations_currency;
                ALTER TABLE beauty_locations ADD CONSTRAINT ck_beauty_locations_currency CHECK (currency IN ('UAH','PLN'));
                ALTER TABLE beauty_product_orders DROP CONSTRAINT IF EXISTS ck_beauty_product_orders_currency;
                ALTER TABLE beauty_product_orders ADD CONSTRAINT ck_beauty_product_orders_currency CHECK (currency IN ('UAH','PLN'));
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Міграція йде роллю-власником без app.tenant_id, а обидві таблиці під FORCE RLS: без зняття FORCE перевірка
            // бачила б 0 рядків і мовчки пропустила PLN-дані. FORCE знімаємо лише на час перевірки (RLS лишається ENABLE,
            // політика не змінюється), у тій самій транзакції повертаємо.
            migrationBuilder.Sql("ALTER TABLE beauty_locations NO FORCE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("ALTER TABLE beauty_product_orders NO FORCE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM beauty_locations WHERE currency <> 'UAH')
                       OR EXISTS (SELECT 1 FROM beauty_product_orders WHERE currency <> 'UAH') THEN
                        RAISE EXCEPTION 'Cannot roll back beauty_location_currency: rows with currency other than UAH exist in beauty_locations or beauty_product_orders (ADR-030 §37.1)';
                    END IF;
                END $$;
                """);
            migrationBuilder.Sql("ALTER TABLE beauty_locations FORCE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("ALTER TABLE beauty_product_orders FORCE ROW LEVEL SECURITY;");

            migrationBuilder.Sql("""
                ALTER TABLE beauty_product_orders DROP CONSTRAINT IF EXISTS ck_beauty_product_orders_currency;
                ALTER TABLE beauty_product_orders ADD CONSTRAINT ck_beauty_product_orders_currency CHECK (currency = 'UAH');
                ALTER TABLE beauty_locations DROP CONSTRAINT IF EXISTS ck_beauty_locations_currency;
                ALTER TABLE beauty_locations DROP COLUMN IF EXISTS currency;
                """);
        }
    }
}
