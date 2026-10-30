using System.Collections.Concurrent;
using System.Text.Json;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Features.Journey;

public static partial class JourneyEndpoints
{
    // Static-client manifest name; never treated as a level if copied into App_Data.
    private const string ManifestFileName = "index.json";
    private const long MaxLevelFileBytes = 512 * 1024;
    private const string LoggerCategory = "MudBlazorWebAppJeremyEtu.Features.Journey.JourneyEndpoints";

    // camelCase and case-sensitive, so file keys must match the schema exactly.
    private static readonly JsonSerializerOptions LevelJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    // Invalid files are logged once per (path, last write time) so the list endpoint does not spam logs.
    private static readonly ConcurrentDictionary<string, DateTime> ReportedInvalidFiles = new(StringComparer.Ordinal);

    public static IEndpointRouteBuilder MapJourneyEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/journey").WithTags("Journey");
        group.MapGet("/levels", async (GameStoragePaths paths,
            ILoggerFactory loggerFactory, CancellationToken cancellationToken) =>
        {
            var levels = await LoadValidLevelsAsync(paths.JourneyLevelsDirectory,
                loggerFactory.CreateLogger(LoggerCategory), cancellationToken);
            return Results.Ok(levels
                .Select(level => new { level.Id, level.Name, level.Subtitle, level.Biome, level.Difficulty, level.AccentColor }));
        });

        group.MapGet("/levels/{id}", async (string id, GameStoragePaths paths,
            ILoggerFactory loggerFactory, CancellationToken cancellationToken) =>
        {
            if (!JourneyLevelSchema.IsValidId(id))
            {
                return Results.BadRequest();
            }

            var path = Path.Combine(paths.JourneyLevelsDirectory, $"{id}.json");
            if (!File.Exists(path))
            {
                return Results.NotFound();
            }

            // Invalid files are not discoverable in the list, so they are not served either.
            var level = await TryLoadLevelAsync(path, loggerFactory.CreateLogger(LoggerCategory), cancellationToken);
            return level is null ? Results.NotFound() : Results.Ok(level);
        });
        return endpoints;
    }

    /// <summary>
    /// Discovers every <c>*.json</c> level in <paramref name="folder"/>, skipping (and logging) invalid files.
    /// Stable order: difficulty, then id (ordinal) — the static <c>wwwroot/journey-levels/index.json</c> uses the same order.
    /// </summary>
    internal static async Task<IReadOnlyList<JourneyLevel>> LoadValidLevelsAsync(string folder, ILogger logger,
        CancellationToken cancellationToken)
    {
        if (!Directory.Exists(folder))
        {
            LogFolderMissing(logger, folder);
            return Array.Empty<JourneyLevel>();
        }

        var levels = new List<JourneyLevel>();
        foreach (var path in Directory.EnumerateFiles(folder, "*.json", SearchOption.TopDirectoryOnly))
        {
            if (!string.Equals(Path.GetExtension(path), ".json", StringComparison.Ordinal)
                || string.Equals(Path.GetFileName(path), ManifestFileName, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var level = await TryLoadLevelAsync(path, logger, cancellationToken);
            if (level is not null)
            {
                levels.Add(level);
            }
        }

        return levels
            .OrderBy(level => level.Difficulty)
            .ThenBy(level => level.Id, StringComparer.Ordinal)
            .ToArray();
    }

    private static async Task<JourneyLevel?> TryLoadLevelAsync(string path, ILogger logger, CancellationToken cancellationToken)
    {
        var fileId = Path.GetFileNameWithoutExtension(path);
        DateTime lastWrite;
        JourneyLevel? level;
        try
        {
            var info = new FileInfo(path);
            lastWrite = info.LastWriteTimeUtc;
            if (info.Length > MaxLevelFileBytes)
            {
                ReportInvalid(logger, path, lastWrite, $"file exceeds {MaxLevelFileBytes} bytes");
                return null;
            }

            await using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            level = await JsonSerializer.DeserializeAsync<JourneyLevel>(stream, LevelJsonOptions, cancellationToken);
        }
        catch (JsonException exception)
        {
            ReportInvalid(logger, path, SafeLastWrite(path), $"malformed JSON: {exception.Message}");
            return null;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // Transient (e.g. file being written); do not cache so the next request retries and logs again.
            LogLevelUnreadable(logger, exception, path);
            return null;
        }

        var errors = JourneyLevelSchema.Validate(level, fileId);
        if (errors.Count > 0)
        {
            ReportInvalid(logger, path, lastWrite, string.Join("; ", errors));
            return null;
        }

        ReportedInvalidFiles.TryRemove(path, out _);
        // Subtitle is optional in the schema; keep the response shape stable with an empty string.
        return level!.Subtitle is null ? level with { Subtitle = string.Empty } : level;
    }

    private static void ReportInvalid(ILogger logger, string path, DateTime lastWrite, string reason)
    {
        if (ReportedInvalidFiles.TryGetValue(path, out var reported) && reported == lastWrite)
        {
            return;
        }

        ReportedInvalidFiles[path] = lastWrite;
        LogLevelInvalid(logger, path, reason);
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Journey level folder {Folder} does not exist; no levels available.")]
    private static partial void LogFolderMissing(ILogger logger, string folder);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Journey level {Path} could not be read; skipped.")]
    private static partial void LogLevelUnreadable(ILogger logger, Exception exception, string path);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Journey level {Path} is invalid and was skipped: {Reason}")]
    private static partial void LogLevelInvalid(ILogger logger, string path, string reason);

    private static DateTime SafeLastWrite(string path)
    {
        try
        {
            return File.GetLastWriteTimeUtc(path);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return DateTime.MinValue;
        }
    }

}
