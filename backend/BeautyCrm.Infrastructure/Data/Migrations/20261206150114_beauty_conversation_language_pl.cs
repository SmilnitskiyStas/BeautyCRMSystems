using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BeautyCrm.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class beauty_conversation_language_pl : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations",
                sql: "language IS NULL OR language IN ('en', 'uk', 'pl')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations");

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations",
                sql: "language IS NULL OR language IN ('en', 'uk')");
        }
    }
}
