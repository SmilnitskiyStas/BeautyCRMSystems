using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BeautyCrm.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class beauty_conversation_language : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "language",
                table: "beauty_conversations",
                type: "character varying(5)",
                maxLength: 5,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations",
                sql: "language IS NULL OR language IN ('en', 'uk')");

            // Наявні чати досі отримували лише українські тексти: фіксуємо це, щоб новий дефолт (en) торкався тільки нових розмов.
            // Колонка в існуючій tenant-таблиці: RLS/FORCE та політика tenant_isolation лишаються без змін.
            migrationBuilder.Sql("UPDATE beauty_conversations SET language = 'uk' WHERE language IS NULL;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_beauty_conversations_language",
                table: "beauty_conversations");

            migrationBuilder.DropColumn(
                name: "language",
                table: "beauty_conversations");
        }
    }
}
