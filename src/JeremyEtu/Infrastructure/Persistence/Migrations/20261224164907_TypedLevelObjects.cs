using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
#pragma warning disable CA1861

namespace JeremyEtu.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class TypedLevelObjects : Migration
{
    // The courses come from their files. Their tables start again empty, and without its digest the site imports them.
    private const string ImportAgain = "PRAGMA user_version = 0;";

    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "LevelObjects");
        migrationBuilder.DropTable(name: "Levels");

        migrationBuilder.CreateTable(
            name: "Levels",
            columns: table => new
            {
                Id = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Name = table.Column<string>(type: "TEXT", maxLength: 128, nullable: false),
                Difficulty = table.Column<int>(type: "INTEGER", nullable: false),
                Length = table.Column<double>(type: "REAL", nullable: false),
                Theme = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false)
            },
            constraints: table => table.PrimaryKey("PK_Levels", x => x.Id));

        migrationBuilder.CreateTable(
            name: "LevelObjects",
            columns: table => new
            {
                LevelId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Position = table.Column<int>(type: "INTEGER", nullable: false),
                Type = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                X = table.Column<double>(type: "REAL", nullable: false),
                Y = table.Column<double>(type: "REAL", nullable: false),
                Width = table.Column<double>(type: "REAL", nullable: false),
                Height = table.Column<double>(type: "REAL", nullable: false),
                Color = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                Value = table.Column<double>(type: "REAL", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_LevelObjects", x => new { x.LevelId, x.Position });
                table.ForeignKey(
                    name: "FK_LevelObjects_Levels_LevelId",
                    column: x => x.LevelId,
                    principalTable: "Levels",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_Levels_Difficulty_Name",
            table: "Levels",
            columns: new[] { "Difficulty", "Name" });

        // No landscape of Horizons ever showed this colour. In SQL: EF would rebuild the table, out of the transaction.
        migrationBuilder.Sql("ALTER TABLE JourneyLevels DROP COLUMN DistantColor;");

        migrationBuilder.Sql(ImportAgain);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(name: "LevelObjects");
        migrationBuilder.DropTable(name: "Levels");

        migrationBuilder.CreateTable(
            name: "Levels",
            columns: table => new
            {
                Id = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Name = table.Column<string>(type: "TEXT", maxLength: 128, nullable: false),
                Author = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Version = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                Difficulty = table.Column<int>(type: "INTEGER", nullable: false),
                Length = table.Column<double>(type: "REAL", nullable: false),
                Theme = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                IsPublished = table.Column<bool>(type: "INTEGER", nullable: false),
                UpdatedAtUtc = table.Column<DateTimeOffset>(type: "TEXT", nullable: false)
            },
            constraints: table => table.PrimaryKey("PK_Levels", x => x.Id));

        migrationBuilder.CreateTable(
            name: "LevelObjects",
            columns: table => new
            {
                LevelId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Position = table.Column<int>(type: "INTEGER", nullable: false),
                ObjectId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                Type = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                X = table.Column<double>(type: "REAL", nullable: false),
                Y = table.Column<double>(type: "REAL", nullable: false),
                Width = table.Column<double>(type: "REAL", nullable: false),
                Height = table.Column<double>(type: "REAL", nullable: false),
                Rotation = table.Column<double>(type: "REAL", nullable: false),
                Color = table.Column<string>(type: "TEXT", maxLength: 32, nullable: true),
                Solid = table.Column<bool>(type: "INTEGER", nullable: false),
                Payload = table.Column<string>(type: "TEXT", maxLength: 1024, nullable: true),
                ZIndex = table.Column<int>(type: "INTEGER", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_LevelObjects", x => new { x.LevelId, x.Position });
                table.ForeignKey(
                    name: "FK_LevelObjects_Levels_LevelId",
                    column: x => x.LevelId,
                    principalTable: "Levels",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_Levels_Difficulty_Name",
            table: "Levels",
            columns: new[] { "Difficulty", "Name" });

        migrationBuilder.AddColumn<string>(name: "DistantColor", table: "JourneyLevels", type: "TEXT", maxLength: 7, nullable: false, defaultValue: "");

        migrationBuilder.Sql(ImportAgain);
    }
}
