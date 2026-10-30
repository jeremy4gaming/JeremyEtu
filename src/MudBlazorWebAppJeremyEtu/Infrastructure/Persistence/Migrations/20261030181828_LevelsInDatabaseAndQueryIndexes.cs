using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
#pragma warning disable CA1861

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LevelsInDatabaseAndQueryIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Scores_LevelId",
                table: "Scores");

            migrationBuilder.CreateTable(
                name: "JourneyLevels",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Name = table.Column<string>(type: "TEXT", maxLength: 128, nullable: false),
                    Subtitle = table.Column<string>(type: "TEXT", maxLength: 256, nullable: false),
                    Biome = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    SkyTop = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    SkyBottom = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    DistantColor = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    MidColor = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    GroundColor = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    AccentColor = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    Difficulty = table.Column<int>(type: "INTEGER", nullable: false),
                    Length = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_JourneyLevels", x => x.Id);
                });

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
                constraints: table =>
                {
                    table.PrimaryKey("PK_Levels", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "JourneyPickupPoints",
                columns: table => new
                {
                    LevelId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Position = table.Column<int>(type: "INTEGER", nullable: false),
                    X = table.Column<double>(type: "REAL", nullable: false),
                    Y = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_JourneyPickupPoints", x => new { x.LevelId, x.Position });
                    table.ForeignKey(
                        name: "FK_JourneyPickupPoints_JourneyLevels_LevelId",
                        column: x => x.LevelId,
                        principalTable: "JourneyLevels",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "JourneyTerrainPoints",
                columns: table => new
                {
                    LevelId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Position = table.Column<int>(type: "INTEGER", nullable: false),
                    X = table.Column<double>(type: "REAL", nullable: false),
                    Y = table.Column<double>(type: "REAL", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_JourneyTerrainPoints", x => new { x.LevelId, x.Position });
                    table.ForeignKey(
                        name: "FK_JourneyTerrainPoints_JourneyLevels_LevelId",
                        column: x => x.LevelId,
                        principalTable: "JourneyLevels",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "LevelObjects",
                columns: table => new
                {
                    LevelId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Position = table.Column<int>(type: "INTEGER", nullable: false),
                    ObjectId = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Type = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                    X = table.Column<float>(type: "REAL", nullable: false),
                    Y = table.Column<float>(type: "REAL", nullable: false),
                    Width = table.Column<float>(type: "REAL", nullable: false),
                    Height = table.Column<float>(type: "REAL", nullable: false),
                    Rotation = table.Column<float>(type: "REAL", nullable: false),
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
                name: "IX_Scores_LevelId_Percentage_Attempts",
                table: "Scores",
                columns: new[] { "LevelId", "Percentage", "Attempts" });

            migrationBuilder.CreateIndex(
                name: "IX_Scores_PlayerId",
                table: "Scores",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_Profiles_TotalStars",
                table: "Profiles",
                column: "TotalStars");

            migrationBuilder.CreateIndex(
                name: "IX_JourneyLevels_Difficulty_Id",
                table: "JourneyLevels",
                columns: new[] { "Difficulty", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_Levels_Difficulty_Name",
                table: "Levels",
                columns: new[] { "Difficulty", "Name" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "JourneyPickupPoints");

            migrationBuilder.DropTable(
                name: "JourneyTerrainPoints");

            migrationBuilder.DropTable(
                name: "LevelObjects");

            migrationBuilder.DropTable(
                name: "JourneyLevels");

            migrationBuilder.DropTable(
                name: "Levels");

            migrationBuilder.DropIndex(
                name: "IX_Scores_LevelId_Percentage_Attempts",
                table: "Scores");

            migrationBuilder.DropIndex(
                name: "IX_Scores_PlayerId",
                table: "Scores");

            migrationBuilder.DropIndex(
                name: "IX_Profiles_TotalStars",
                table: "Profiles");

            migrationBuilder.CreateIndex(
                name: "IX_Scores_LevelId",
                table: "Scores",
                column: "LevelId");
        }
    }
}
