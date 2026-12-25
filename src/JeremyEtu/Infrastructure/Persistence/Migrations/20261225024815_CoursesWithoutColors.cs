using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace JeremyEtu.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class CoursesWithoutColors : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) =>
        // The theme of a course gives its colours. In SQL: EF would rebuild the table, out of the transaction.
        migrationBuilder.Sql("ALTER TABLE LevelObjects DROP COLUMN Color;");

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<string>(name: "Color", table: "LevelObjects", type: "TEXT", maxLength: 32, nullable: false, defaultValue: "");
}
