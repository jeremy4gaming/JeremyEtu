using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Data;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class GameApiFixture : IDisposable
{
    public string StorageRoot { get; } = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));
    public WebApplicationFactory<Program> Factory { get; }
    public HttpClient Client { get; }

    public GameApiFixture()
    {
        var projectRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../MudBlazorWebAppJeremyEtu"));
        var levelsRoot = Path.Combine(StorageRoot, "journey-levels");
        Directory.CreateDirectory(levelsRoot);
        foreach (var file in Directory.EnumerateFiles(Path.Combine(projectRoot, "App_Data", "journey-levels"), "*.json"))
        {
            File.Copy(file, Path.Combine(levelsRoot, Path.GetFileName(file)));
        }
        File.WriteAllText(Path.Combine(levelsRoot, "broken-level.json"), "not JSON");

        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseContentRoot(projectRoot);
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GameStorage:RootPath"] = StorageRoot,
                ["GameToken:SigningKey"] = Convert.ToHexString(RandomNumberGenerator.GetBytes(32))
            }));
        });
        Client = Factory.CreateClient();
    }

    public void Dispose()
    {
        Client.Dispose();
        Factory.Dispose();
        Directory.Delete(StorageRoot, recursive: true);
    }
}

public sealed class GameApiTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    [Theory]
    [InlineData("/api/game/levels/..%5Cauth%5Cusers")]
    [InlineData("/api/game/profiles/..%5Cauth%5Cusers")]
    [InlineData("/api/journey/levels/--invalid--")]
    [InlineData("/api/journey/levels/name.json")]
    public async Task InvalidIdsReturnBadRequest(string url)
    {
        using var response = await fixture.Client.GetAsync(url, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task JourneyDiscoversValidLevelsAndSkipsMalformedFiles()
    {
        var levels = await fixture.Client.GetFromJsonAsync<JsonElement[]>("/api/journey/levels", TestContext.Current.CancellationToken);
        Assert.NotNull(levels);
        Assert.Contains(levels, level => level.GetProperty("id").GetString() == "aube-des-dunes");
        Assert.DoesNotContain(levels, level => level.GetProperty("id").GetString() == "broken-level");
        using var detail = await fixture.Client.GetAsync("/api/journey/levels/aube-des-dunes", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, detail.StatusCode);
        using var invalidDetail = await fixture.Client.GetAsync("/api/journey/levels/broken-level", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, invalidDetail.StatusCode);
    }

    [Theory]
    [InlineData("register", null, "password123")]
    [InlineData("register", "player", "short")]
    [InlineData("login", "player", null)]
    [InlineData("login", "", "password123")]
    public async Task MalformedAuthenticationReturnsBadRequest(string action, string? userName, string? password)
    {
        using var response = await fixture.Client.PostAsJsonAsync($"/api/game/auth/{action}", new { userName, password }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RegistrationLoginAndDuplicateDetectionStillWork()
    {
        const string userName = "roundtrip-player";
        const string password = "password123";
        using var registration = await fixture.Client.PostAsJsonAsync("/api/game/auth/register", new AuthRequestDto(userName, password), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponseDto>(TestContext.Current.CancellationToken);
        Assert.NotNull(auth);
        Assert.False(string.IsNullOrWhiteSpace(auth.Token));

        using var duplicate = await fixture.Client.PostAsJsonAsync("/api/game/auth/register", new AuthRequestDto(userName, password), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        using var login = await fixture.Client.PostAsJsonAsync("/api/game/auth/login", new AuthRequestDto(userName, password), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        using var incorrect = await fixture.Client.PostAsJsonAsync("/api/game/auth/login", new AuthRequestDto(userName, "incorrect"), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, incorrect.StatusCode);

        var users = await fixture.Factory.Services.GetRequiredService<AuthRepository>().GetUsersAsync(TestContext.Current.CancellationToken);
        Assert.NotNull(users);
        Assert.Equal(PasswordVerificationResult.Success, GamePasswordHasher.Verify(userName, users[userName], password));
    }

    [Fact]
    public async Task LegacyLoginUpgradesTheHashWithoutResettingThePassword()
    {
        const string userName = "legacy-player";
        const string password = "short";
        var repository = fixture.Factory.Services.GetRequiredService<AuthRepository>();
        var legacyHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(password)));
        Assert.True(await repository.TryRegisterAsync(userName, legacyHash, TestContext.Current.CancellationToken));
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/auth/login", new AuthRequestDto(userName, password), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var users = await repository.GetUsersAsync(TestContext.Current.CancellationToken);
        Assert.NotNull(users);
        Assert.NotEqual(legacyHash, users[userName]);
        Assert.Equal(PasswordVerificationResult.Success, GamePasswordHasher.Verify(userName, users[userName], password));
    }

    [Fact]
    public async Task ConcurrentRegistrationsDoNotLoseUsers()
    {
        var names = Enumerable.Range(0, 6).Select(index => $"parallel-player-{index}").ToArray();
        var responses = await Task.WhenAll(names.Select(name =>
            fixture.Client.PostAsJsonAsync("/api/game/auth/register", new AuthRequestDto(name, "password123"), TestContext.Current.CancellationToken)));
        foreach (var response in responses)
        {
            using (response) Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }
        var users = await fixture.Factory.Services.GetRequiredService<AuthRepository>().GetUsersAsync(TestContext.Current.CancellationToken);
        Assert.NotNull(users);
        Assert.All(names, name => Assert.True(users.ContainsKey(name)));
    }

    [Fact]
    public async Task GuestScoresRemainAcceptedButAreNeverMarkedVerified()
    {
        var request = new SubmitScoreRequestDto("guest", "Voyageur", "nebula-run", "Nebula Run", 1, 100, 100, 3);
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores", request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var score = await response.Content.ReadFromJsonAsync<ScoreDto>(TestContext.Current.CancellationToken);
        Assert.NotNull(score);
        Assert.False(score.IsVerified);
        using var invalid = await fixture.Client.PostAsJsonAsync("/api/game/scores", request with { Stars = 100 }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
    }

    [Fact]
    public async Task MalformedProfilesReturnBadRequest()
    {
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new { displayName = (string?)null, bio = "test" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public void ProductionStartupRequiresAnExplicitSigningKey()
    {
        using var factory = fixture.Factory.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Production");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GameToken:SigningKey"] = string.Empty
            }));
        });
        Assert.Throws<OptionsValidationException>(() => factory.CreateClient());
    }
}
