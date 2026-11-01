using Microsoft.Extensions.Options;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

internal sealed class GameStoragePaths(IHostEnvironment environment, IOptions<GameStorageOptions> options)
{
    private readonly GameStorageOptions _options = options.Value;

    public string ContentDirectory => Resolve(_options.ContentPath);
    public string DataDirectory => Resolve(_options.DataPath);
    public string LevelsDirectory => Path.Combine(ContentDirectory, _options.LevelsFolder);
    public string JourneyLevelsDirectory => Path.Combine(ContentDirectory, _options.JourneyLevelsFolder);
    public string DatabasePath => Path.Combine(DataDirectory, _options.DatabaseFileName);

    private string Resolve(string path) => Path.GetFullPath(Path.Combine(environment.ContentRootPath, path));
}
