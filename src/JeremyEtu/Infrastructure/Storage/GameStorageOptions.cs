using System.ComponentModel.DataAnnotations;

namespace JeremyEtu.Infrastructure.Storage;

internal sealed class GameStorageOptions
{
    public const string SectionName = "GameStorage";

    /// <summary>Read-only game content shipped with the app (level files). Relative to the content root.</summary>
    [Required]
    public string ContentPath { get; set; } = "App_Data";

    /// <summary>Writable data (SQLite database). Point it outside the deployment folder in production.</summary>
    [Required]
    public string DataPath { get; set; } = "App_Data";
}
