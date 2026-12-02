using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BeautyCrm.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class beauty_channel_connections : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "contact_display_name",
                table: "beauty_conversations",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "external_account_id",
                table: "beauty_channels",
                type: "character varying(128)",
                maxLength: 128,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "external_account_label",
                table: "beauty_channels",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "external_account_verified_at",
                table: "beauty_channels",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "last_error",
                table: "beauty_channels",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "last_error_at",
                table: "beauty_channels",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "last_inbound_at",
                table: "beauty_channels",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_beauty_messages_last_inbound",
                table: "beauty_messages",
                columns: new[] { "tenant_id", "conversation_id", "sent_at" },
                descending: new[] { false, false, true },
                filter: "direction = 'inbound'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_conversations_contact_display_name",
                table: "beauty_conversations",
                sql: "contact_display_name IS NULL OR char_length(contact_display_name) BETWEEN 1 AND 60");

            migrationBuilder.CreateIndex(
                name: "ux_beauty_channels_type_external_account",
                table: "beauty_channels",
                columns: new[] { "type", "external_account_id" },
                unique: true,
                filter: "external_account_id IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_channels_external_account_id",
                table: "beauty_channels",
                sql: "external_account_id IS NULL OR external_account_id ~ '^[0-9A-Za-z_.:-]{1,128}$'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_channels_last_error",
                table: "beauty_channels",
                sql: "last_error IS NULL OR last_error ~ '^[a-z0-9_]{1,64}$'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_channels_last_error_at",
                table: "beauty_channels",
                sql: "(last_error IS NULL) = (last_error_at IS NULL)");

            // §36.2 / ADR-029: адитивно, без backfill (нові колонки NULL), тому FORCE RLS не чіпаємо.
            // Спільний Meta-webhook не знає tenant: SELECT-only permissive політика (як channel_webhook_lookup) відкриває
            // лише рядок з точним (type, external_account_id), коли обидва GUC задані транзакційно (ChannelDirectory).
            migrationBuilder.Sql(@"
                CREATE POLICY channel_external_lookup ON beauty_channels
                    FOR SELECT
                    USING (external_account_id IS NOT NULL
                        AND type = NULLIF(current_setting('app.channel_lookup_type', true), '')
                        AND external_account_id = NULLIF(current_setting('app.channel_lookup_external_id', true), ''));");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // політика залежить від колонки external_account_id - прибираємо першою
            migrationBuilder.Sql("DROP POLICY IF EXISTS channel_external_lookup ON beauty_channels;");

            migrationBuilder.DropIndex(
                name: "ix_beauty_messages_last_inbound",
                table: "beauty_messages");

            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_conversations_contact_display_name",
                table: "beauty_conversations");

            migrationBuilder.DropIndex(
                name: "ux_beauty_channels_type_external_account",
                table: "beauty_channels");

            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_channels_external_account_id",
                table: "beauty_channels");

            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_channels_last_error",
                table: "beauty_channels");

            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_channels_last_error_at",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "contact_display_name",
                table: "beauty_conversations");

            migrationBuilder.DropColumn(
                name: "external_account_id",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "external_account_label",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "external_account_verified_at",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "last_error",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "last_error_at",
                table: "beauty_channels");

            migrationBuilder.DropColumn(
                name: "last_inbound_at",
                table: "beauty_channels");
        }
    }
}
