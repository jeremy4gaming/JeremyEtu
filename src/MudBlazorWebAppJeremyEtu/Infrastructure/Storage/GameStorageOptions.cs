using System.ComponentModel.DataAnnotations;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

internal sealed class GameStorageOptions
{
    public const string SectionName = "GameStorage";

    /// <summary>Read-only game content shipped with the app (level files). Relative to the content root.</summary>
    [Required]
    public string ContentPath { get; set; } = "App_Data";

    /// <summary>Writable data (SQLite database). Point it outside the deployment folder in production.</summary>
    [Required]
    public string DataPath { get; set; } = "App_Data";

    [Required]
    public string DatabaseFileName { get; set; } = "game.db";

    [Required]
    public string LevelsFolder { get; set; } = "levels";

    [Required]
    public string JourneyLevelsFolder { get; set; } = "journey-levels";
}
