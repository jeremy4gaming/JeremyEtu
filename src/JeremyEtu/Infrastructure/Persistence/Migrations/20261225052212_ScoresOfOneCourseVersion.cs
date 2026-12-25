using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace JeremyEtu.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class ScoresOfOneCourseVersion : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_Scores_LevelId_Percentage_Attempts",
            table: "Scores");

        migrationBuilder.AddColumn<int>(
            name: "CourseVersion",
            table: "Scores",
            type: "INTEGER",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.CreateIndex(
            name: "IX_Scores_LevelId_CourseVersion_Percentage_Attempts",
            table: "Scores",
            columns: new[] { "LevelId", "CourseVersion", "Percentage", "Attempts" });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(
            name: "IX_Scores_LevelId_CourseVersion_Percentage_Attempts",
            table: "Scores");

        migrationBuilder.DropColumn(
            name: "CourseVersion",
            table: "Scores");

        migrationBuilder.CreateIndex(
            name: "IX_Scores_LevelId_Percentage_Attempts",
            table: "Scores",
            columns: new[] { "LevelId", "Percentage", "Attempts" });
    }
}
