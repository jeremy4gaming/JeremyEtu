using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using JeremyEtu.Features;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Features.Journey;
using JeremyEtu.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;

namespace JeremyEtu.Infrastructure.Persistence;

/// <summary>
/// Imports the level files shipped with the app, and imports them again when a new version of the site changes them:
/// SQLite keeps a digest of the files for us (<c>user_version</c>).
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
        string[] files = [.. EnumerateJson(paths.ImmersiveLevels), .. EnumerateJson(paths.JourneyLevels)];
        var digest = await DigestAsync(files, cancellationToken).ConfigureAwait(false);
        var imported = await db.Database.SqlQuery<int>($"SELECT user_version AS Value FROM pragma_user_version").SingleAsync(cancellationToken).ConfigureAwait(false);
        // Without any file, the folder is missing or misnamed: what is already in the database is better than nothing.
        if (files.Length == 0 || imported == digest) return;

        using var transaction = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await db.Levels.ExecuteDeleteAsync(cancellationToken).ConfigureAwait(false);
        await db.JourneyLevels.ExecuteDeleteAsync(cancellationToken).ConfigureAwait(false);
        await SeedLevelsAsync(db, cancellationToken).ConfigureAwait(false);
        await SeedJourneyLevelsAsync(db, cancellationToken).ConfigureAwait(false);
#pragma warning disable EF1002 // A number, and SQLite takes no parameter here.
        await db.Database.ExecuteSqlRawAsync($"PRAGMA user_version = {digest}", cancellationToken).ConfigureAwait(false);
#pragma warning restore EF1002
        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    private static async Task<int> DigestAsync(string[] files, CancellationToken cancellationToken)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var file in files)
        {
            hash.AppendData(await File.ReadAllBytesAsync(file, cancellationToken).ConfigureAwait(false));
        }

        return BinaryPrimitives.ReadInt32LittleEndian(hash.GetHashAndReset());
    }

    private async Task SeedLevelsAsync(GameDbContext db, CancellationToken cancellationToken)
    {
        foreach (var path in EnumerateJson(paths.ImmersiveLevels))
        {
            var fileId = Path.GetFileNameWithoutExtension(path);
            if (await ReadAsync<LevelDto>(path, LevelJson, cancellationToken).ConfigureAwait(false) is not { } dto)
            {
                continue;
            }

            if (!GameId.IsValid(dto.Id) || dto.Id != fileId || dto.Objects.Any(item => item is not { IsComplete: true }))
            {
                LogSkipped(logger, path, "invalid id or incomplete object");
                continue;
            }

            var level = new Level
            {
                Id = dto.Id,
                Name = dto.Name,
                Difficulty = dto.Difficulty,
                Length = dto.Length,
                Theme = dto.Theme
            };
            foreach (var (index, item) in dto.Objects.Index())
            {
                level.Objects.Add(new LevelObject
                {
                    LevelId = dto.Id,
                    Position = index,
                    Type = item.Type,
                    X = item.X,
                    Y = item.Y,
                    Width = item.Width,
                    Height = item.Height,
                    Color = item.Color,
                    Value = item.Value
                });
            }

            db.Levels.Add(level);
        }

        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }

    private async Task SeedJourneyLevelsAsync(GameDbContext db, CancellationToken cancellationToken)
    {
        foreach (var path in EnumerateJson(paths.JourneyLevels))
        {
            var fileId = Path.GetFileNameWithoutExtension(path);
            if (await ReadAsync<JourneyLevel>(path, JourneyJson, cancellationToken).ConfigureAwait(false) is not { } dto)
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
                MidColor = dto.MidColor,
                GroundColor = dto.GroundColor,
                AccentColor = dto.AccentColor,
                Difficulty = dto.Difficulty,
                Length = dto.Length
            };
            foreach (var (index, (x, y)) in dto.Terrain.Index())
            {
                level.Terrain.Add(new JourneyTerrainPoint { LevelId = dto.Id, Position = index, X = x, Y = y });
            }

            foreach (var (index, (x, y)) in dto.Pickups.Index())
            {
                level.Pickups.Add(new JourneyPickupPoint { LevelId = dto.Id, Position = index, X = x, Y = y });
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
