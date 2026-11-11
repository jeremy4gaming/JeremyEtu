using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class _20261111174352_ScoreRankingIndex : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateIndex(
            name: "IX_Scores_Percentage_Attempts_Id",
            table: "Scores",
            columns: new[] { "Percentage", "Attempts", "Id" },
            descending: new[] { true, false, false });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_Scores_Percentage_Attempts_Id",
            table: "Scores");
    }
}
