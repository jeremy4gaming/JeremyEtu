using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Journey;
using MudBlazorWebAppJeremyEtu.Features.Levels;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

/// <summary>
/// One-time import of the level files shipped with the app. Levels that already exist in the
/// database are never touched, so the database stays the only source of truth at runtime.
/// </summary>
internal sealed partial class GameContentSeeder(GameStoragePaths paths, ILogger<GameContentSeeder> logger)
{
    private const long MaxFileBytes = 512 * 1024;

    private static readonly JsonSerializerOptions LevelJson = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(namingPolicy: null, allowIntegerValues: false) },
        // An incomplete file is skipped here instead of failing the insert, which would stop the whole site from starting.
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true
    };

    private static readonly JsonSerializerOptions JourneyJson = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public async Task SeedAsync(GameDbContext db, CancellationToken cancellationToken)
    {
        await SeedLevelsAsync(db, cancellationToken).ConfigureAwait(false);
        await SeedJourneyLevelsAsync(db, cancellationToken).ConfigureAwait(false);
    }

    private async Task SeedLevelsAsync(GameDbContext db, CancellationToken cancellationToken)
    {
        var known = (await db.Levels.Select(level => level.Id).ToListAsync(cancellationToken).ConfigureAwait(false)).ToHashSet(StringComparer.Ordinal);
        foreach (var path in EnumerateJson(paths.LevelsDirectory))
        {
            var fileId = Path.GetFileNameWithoutExtension(path);
            if (known.Contains(fileId) || await ReadAsync<LevelDto>(path, LevelJson, cancellationToken).ConfigureAwait(false) is not { } dto)
            {
                continue;
            }

            if (!GameId.IsValid(dto.Metadata.Id) || dto.Metadata.Id != fileId || dto.Objects.Any(item => item is null))
            {
                LogSkipped(logger, path, "invalid id or empty object");
                continue;
            }

            var meta = dto.Metadata;
            var level = new Level
            {
                Id = meta.Id,
                Name = meta.Name,
                Author = meta.Author,
                Version = meta.Version,
                Difficulty = meta.Difficulty,
                Length = meta.Length,
                Theme = meta.Theme,
                IsPublished = meta.IsPublished,
                UpdatedAtUtc = meta.UpdatedAtUtc
            };
            for (var index = 0; index < dto.Objects.Count; index++)
            {
                var item = dto.Objects[index];
                level.Objects.Add(new LevelObject
                {
                    LevelId = meta.Id,
                    Position = index,
                    ObjectId = item.Id,
                    Type = item.Type,
                    X = item.X,
                    Y = item.Y,
                    Width = item.Width,
                    Height = item.Height,
                    Rotation = item.Rotation,
                    Color = item.Color,
                    Solid = item.Solid,
                    Payload = item.Payload,
                    ZIndex = item.ZIndex
                });
            }

            db.Levels.Add(level);
        }

        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    private async Task SeedJourneyLevelsAsync(GameDbContext db, CancellationToken cancellationToken)
    {
        var known = (await db.JourneyLevels.Select(level => level.Id).ToListAsync(cancellationToken).ConfigureAwait(false)).ToHashSet(StringComparer.Ordinal);
        foreach (var path in EnumerateJson(paths.JourneyLevelsDirectory))
        {
            var fileId = Path.GetFileNameWithoutExtension(path);
            if (known.Contains(fileId) || string.Equals(fileId, "index", StringComparison.OrdinalIgnoreCase)
                || await ReadAsync<JourneyLevel>(path, JourneyJson, cancellationToken).ConfigureAwait(false) is not { } dto)
            {
                continue;
            }

            var errors = JourneyLevelSchema.Validate(dto, fileId);
            if (errors.Count > 0)
            {
                LogSkipped(logger, path, string.Join("; ", errors));
                continue;
            }

            var level = new JourneyLevelEntity
            {
                Id = dto.Id,
                Name = dto.Name,
                Subtitle = dto.Subtitle ?? string.Empty,
                Biome = dto.Biome,
                SkyTop = dto.SkyTop,
                SkyBottom = dto.SkyBottom,
                DistantColor = dto.DistantColor,
                MidColor = dto.MidColor,
                GroundColor = dto.GroundColor,
                AccentColor = dto.AccentColor,
                Difficulty = dto.Difficulty,
                Length = dto.Length
            };
            for (var index = 0; index < dto.Terrain.Count; index++)
            {
                level.Terrain.Add(new JourneyTerrainPoint { LevelId = dto.Id, Position = index, X = dto.Terrain[index].X, Y = dto.Terrain[index].Y });
            }

            for (var index = 0; index < dto.Pickups.Count; index++)
            {
                level.Pickups.Add(new JourneyPickupPoint { LevelId = dto.Id, Position = index, X = dto.Pickups[index].X, Y = dto.Pickups[index].Y });
            }

            db.JourneyLevels.Add(level);
        }

        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    private static IEnumerable<string> EnumerateJson(string folder) =>
        Directory.Exists(folder) ? Directory.EnumerateFiles(folder, "*.json", SearchOption.TopDirectoryOnly).Order(StringComparer.Ordinal) : [];

    private async Task<T?> ReadAsync<T>(string path, JsonSerializerOptions options, CancellationToken cancellationToken) where T : class
    {
        try
        {
            if (new FileInfo(path).Length > MaxFileBytes)
            {
                LogSkipped(logger, path, $"file exceeds {MaxFileBytes} bytes");
                return null;
            }

            using var stream = File.OpenRead(path);
            return await JsonSerializer.DeserializeAsync<T>(stream, options, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is JsonException or IOException or UnauthorizedAccessException)
        {
            LogSkipped(logger, path, exception.Message);
            return null;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Level file {Path} was not imported: {Reason}")]
    private static partial void LogSkipped(ILogger logger, string path, string reason);
}
