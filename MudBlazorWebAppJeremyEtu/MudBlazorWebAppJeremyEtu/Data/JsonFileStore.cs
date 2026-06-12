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
        _rootPath = Path.Combine(environment.ContentRootPath, options.Value.RootPath);
        Directory.CreateDirectory(_rootPath);
    }

    public async Task<T?> ReadAsync<T>(string relativePath, CancellationToken cancellationToken = default)
    {
        var fullPath = GetFullPath(relativePath);
        if (!File.Exists(fullPath))
        {
            return default;
        }

        await using var stream = File.Open(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read);
        return await JsonSerializer.DeserializeAsync<T>(stream, Options, cancellationToken);
    }

    public async Task WriteAsync<T>(string relativePath, T value, CancellationToken cancellationToken = default)
    {
        var fullPath = GetFullPath(relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);

        await using var stream = File.Open(fullPath, FileMode.Create, FileAccess.Write, FileShare.None);
        await JsonSerializer.SerializeAsync(stream, value, Options, cancellationToken);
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
            await using var stream = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read);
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
        var safeRelativePath = relativePath.Replace('/', Path.DirectorySeparatorChar);
        return Path.Combine(_rootPath, safeRelativePath);
    }
}
