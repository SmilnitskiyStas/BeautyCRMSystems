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
            // Міграція виконується роллю-власником без app.tenant_id, а таблиця під FORCE RLS: без цього UPDATE зачепить 0 рядків.
            // FORCE знімаємо лише на час UPDATE (як у beauty_chat_buttons / TASK-736); RLS лишається ENABLE, політика tenant_isolation не змінюється.
            // Ідемпотентно: чіпає лише language IS NULL (на staging дані вже виправлено вручну).
            migrationBuilder.Sql("ALTER TABLE beauty_conversations NO FORCE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("UPDATE beauty_conversations SET language = 'uk' WHERE language IS NULL;");
            migrationBuilder.Sql("ALTER TABLE beauty_conversations FORCE ROW LEVEL SECURITY;");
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
