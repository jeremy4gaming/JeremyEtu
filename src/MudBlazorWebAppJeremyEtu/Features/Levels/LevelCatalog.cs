using System.Text.Json;
using System.Text.Json.Serialization;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Features.Levels;

public sealed class LevelCatalog(GameStoragePaths paths)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() }
    };

    public async Task<IReadOnlyList<LevelSummaryDto>> GetAllAsync(CancellationToken cancellationToken)
    {
        if (!Directory.Exists(paths.LevelsDirectory))
        {
            return [];
        }

        var levels = new List<LevelDto>();
        foreach (var file in Directory.EnumerateFiles(paths.LevelsDirectory, "*.json", SearchOption.TopDirectoryOnly))
        {
            if (await ReadAsync(file, cancellationToken) is { } level)
            {
                levels.Add(level);
            }
        }

        return levels
            .Select(level => new LevelSummaryDto(
                level.Metadata.Id,
                level.Metadata.Name,
                level.Metadata.Author,
                level.Metadata.Difficulty,
                level.Metadata.Length,
                level.Metadata.Theme,
                level.Metadata.IsPublished,
                level.Metadata.UpdatedAtUtc))
            .OrderBy(level => level.Difficulty)
            .ThenBy(level => level.Name)
            .ToArray();
    }

    public Task<LevelDto?> GetByIdAsync(string id, CancellationToken cancellationToken)
    {
        // Callers validate the id with GameId.IsValid, so it cannot contain path separators.
        var path = Path.Combine(paths.LevelsDirectory, $"{id}.json");
        return File.Exists(path) ? ReadAsync(path, cancellationToken) : Task.FromResult<LevelDto?>(null);
    }

    private static async Task<LevelDto?> ReadAsync(string path, CancellationToken cancellationToken)
    {
        await using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        return await JsonSerializer.DeserializeAsync<LevelDto>(stream, JsonOptions, cancellationToken);
    }
}
