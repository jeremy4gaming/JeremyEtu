using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Models;

namespace MudBlazorWebAppJeremyEtu.Data;

public sealed class JsonFileStore
{
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    static JsonFileStore()
    {
        Options.Converters.Add(new JsonStringEnumConverter());
    }

    private readonly string _rootPath;

    public JsonFileStore(IWebHostEnvironment environment, IOptions<GameStorageOptions> options)
    {
        _rootPath = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.Value.RootPath));
        Directory.CreateDirectory(_rootPath);
    }

    public async Task<T?> ReadAsync<T>(string relativePath, CancellationToken cancellationToken = default)
    {
        var fullPath = GetFullPath(relativePath);
        if (!File.Exists(fullPath))
        {
            return default;
        }

        await using var stream = File.Open(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        return await JsonSerializer.DeserializeAsync<T>(stream, Options, cancellationToken);
    }

    public async Task WriteAsync<T>(string relativePath, T value, CancellationToken cancellationToken = default)
    {
        var fullPath = GetFullPath(relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);

        // Publish a complete document atomically: concurrent readers see the old
        // or the new version, never a partially written JSON file.
        var temporaryPath = $"{fullPath}.{Guid.NewGuid():N}.tmp";
        try
        {
            await using (var stream = File.Open(temporaryPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                await JsonSerializer.SerializeAsync(stream, value, Options, cancellationToken);
            }

            cancellationToken.ThrowIfCancellationRequested();
            File.Move(temporaryPath, fullPath, overwrite: true);
        }
        finally
        {
            File.Delete(temporaryPath);
        }
    }

    public async Task<IReadOnlyList<T>> ReadFolderAsync<T>(string relativeFolder, CancellationToken cancellationToken = default)
    {
        var folderPath = GetFullPath(relativeFolder);
        if (!Directory.Exists(folderPath))
        {
            return Array.Empty<T>();
        }

        var results = new List<T>();
        foreach (var file in Directory.EnumerateFiles(folderPath, "*.json", SearchOption.TopDirectoryOnly))
        {
            await using var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            var item = await JsonSerializer.DeserializeAsync<T>(stream, Options, cancellationToken);
            if (item is not null)
            {
                results.Add(item);
            }
        }

        return results;
    }

    private string GetFullPath(string relativePath)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(relativePath);
        // Normalize both separators so Windows traversal is rejected on macOS too.
        var safeRelativePath = relativePath.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
        if (Path.IsPathRooted(safeRelativePath))
        {
            throw new ArgumentException("Storage paths must be relative.", nameof(relativePath));
        }

        var fullPath = Path.GetFullPath(Path.Combine(_rootPath, safeRelativePath));
        var resolvedRelativePath = Path.GetRelativePath(_rootPath, fullPath);
        if (resolvedRelativePath == ".." || resolvedRelativePath.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal) ||
            Path.IsPathRooted(resolvedRelativePath))
        {
            throw new ArgumentException("Storage paths must stay inside the configured root.", nameof(relativePath));
        }

        return fullPath;
    }
}
