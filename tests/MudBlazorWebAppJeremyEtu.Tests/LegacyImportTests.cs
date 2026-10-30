using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class LegacyImportTests : IDisposable
{
    private static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);

    private readonly string _root = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task JsonFilesFromOlderVersionsAreImportedIntoTheDatabaseOnce()
    {
        var joinedAt = new DateTimeOffset(2026, 1, 2, 3, 4, 5, TimeSpan.Zero);
        var legacyHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("old-secret")));
        WriteJson("auth/users.json", new Dictionary<string, string> { ["Legacy Player"] = legacyHash });
        WriteJson("profiles/profile-1.json", new ProfileDto("profile-1", "Legacy Player", "bio", 3, 2, joinedAt));
        WriteJson("scores/score-1.json", new ScoreDto("score-1", "profile-1", "Legacy Player", "nebula-run", "Nebula Run", 4, 90, 80, 2, joinedAt, false));

        using var factory = CreateFactory();
        using var client = factory.CreateClient();

        using var login = await client.PostAsJsonAsync("/api/game/auth/login", new AuthRequestDto("legacy player", "old-secret"), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var auth = await login.Content.ReadFromJsonAsync<AuthResponseDto>(TestContext.Current.CancellationToken);
        Assert.Equal("profile-1", auth!.Profile.Id);
        Assert.Equal(3, auth.Profile.TotalStars);

        var scores = await client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores", TestContext.Current.CancellationToken);
        Assert.Contains(scores!, score => score.Id == "score-1" && score.Percentage == 80);

        using var wrong = await client.PostAsJsonAsync("/api/game/auth/login", new AuthRequestDto("Legacy Player", "wrong"), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
    }

    [Fact]
    public async Task ScoresAloneAreImportedWhenThereAreNoAccountsOrProfiles()
    {
        var completedAt = new DateTimeOffset(2026, 7, 17, 15, 23, 0, TimeSpan.Zero);
        WriteJson("scores/score-only.json", new ScoreDto("score-only", "guest", "Voyageur", "nebula-run", "Nebula Run", 2, 80, 70, 1, completedAt, false));

        using var factory = CreateFactory();
        using var client = factory.CreateClient();

        var scores = await client.GetFromJsonAsync<ScoreDto[]>("/api/game/scores", TestContext.Current.CancellationToken);
        Assert.Single(scores!, score => score.Id == "score-only" && score.Percentage == 70);
    }

    [Fact]
    public async Task HealthEndpointReportsTheDatabase()
    {
        using var factory = CreateFactory();
        using var client = factory.CreateClient();
        using var response = await client.GetAsync("/health", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.True(File.Exists(Path.Combine(_root, "game.db")));
    }

    public void Dispose()
    {
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (Directory.Exists(_root))
        {
            Directory.Delete(_root, recursive: true);
        }
    }

    private WebApplicationFactory<Program> CreateFactory()
    {
        Directory.CreateDirectory(_root);
        return new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GameStorage:ContentPath"] = _root,
                ["GameStorage:DataPath"] = _root,
                ["GameToken:SigningKey"] = Convert.ToHexString(RandomNumberGenerator.GetBytes(32))
            }));
        });
    }

    private void WriteJson<T>(string relativePath, T value)
    {
        var path = Path.Combine(_root, relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(value, WebJson));
    }
}
