using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class GameApiFixture : IDisposable
{
    private readonly WebApplicationFactory<Program> _baseFactory;

    public string StorageRoot { get; } = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));
    internal WebApplicationFactory<Program> Factory { get; }
    public HttpClient Client { get; }

    public GameApiFixture()
    {
        var projectRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../src/MudBlazorWebAppJeremyEtu"));
        var levelsRoot = Path.Combine(StorageRoot, "journey-levels");
        Directory.CreateDirectory(levelsRoot);
        foreach (var file in Directory.EnumerateFiles(Path.Combine(projectRoot, "App_Data", "journey-levels"), "*.json"))
        {
            File.Copy(file, Path.Combine(levelsRoot, Path.GetFileName(file)));
        }
        File.WriteAllText(Path.Combine(levelsRoot, "broken-level.json"), "not JSON");
        var gameLevelsRoot = Path.Combine(StorageRoot, "levels");
        Directory.CreateDirectory(gameLevelsRoot);
        foreach (var file in Directory.EnumerateFiles(Path.Combine(projectRoot, "App_Data", "levels"), "*.json"))
        {
            File.Copy(file, Path.Combine(gameLevelsRoot, Path.GetFileName(file)));
        }
        // Files that would stop the site from starting if they reached the database.
        const string BrokenMetadata = """{"id":"broken-name","name":null,"author":"T","version":"1","difficulty":1,"length":1,"theme":"T","isPublished":true,"updatedAtUtc":"2026-01-01T00:00:00Z"}""";
        File.WriteAllText(Path.Combine(gameLevelsRoot, "broken-name.json"), $$"""{"metadata":{{BrokenMetadata}},"objects":[]}""");
        File.WriteAllText(Path.Combine(gameLevelsRoot, "broken-object.json"),
            $$"""{"metadata":{{BrokenMetadata.Replace("broken-name", "broken-object", StringComparison.Ordinal).Replace("null", "\"N\"", StringComparison.Ordinal)}},"objects":[null]}""");
        File.WriteAllText(Path.Combine(gameLevelsRoot, "broken-missing.json"), """{"metadata":{"id":"broken-missing"}}""");

        _baseFactory = new WebApplicationFactory<Program>();
        Factory = _baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseContentRoot(projectRoot);
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GameStorage:ContentPath"] = StorageRoot,
                ["GameStorage:DataPath"] = StorageRoot,
                ["RateLimits:AuthPerMinute"] = "1000",
                ["RateLimits:WritePerMinute"] = "1000"
            }));
        });
        Client = Factory.CreateClient();
    }

    public void Dispose()
    {
        Client.Dispose();
        Factory.Dispose();
        _baseFactory.Dispose();
        Directory.Delete(StorageRoot, recursive: true);
    }
}

public sealed class GameApiTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    public static TheoryData<Uri> InvalidIds =>
    [
        new Uri("/api/game/levels/..%5Cauth%5Cusers", UriKind.Relative),
        new Uri("/api/game/profiles/..%5Cauth%5Cusers", UriKind.Relative),
        new Uri("/api/journey/levels/--invalid--", UriKind.Relative),
        new Uri("/api/journey/levels/name.json", UriKind.Relative)
    ];

    [Theory]
    [MemberData(nameof(InvalidIds))]
    public async Task InvalidIdsReturnBadRequest(Uri url)
    {
        using var response = await fixture.Client.GetAsync(url, TestContext.Current.CancellationToken).ConfigureAwait(true);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task JourneyDiscoversValidLevelsAndSkipsMalformedFiles()
    {
        var levels = await fixture.Client.GetFromJsonAsync<JsonElement[]>("/api/journey/levels", TestContext.Current.CancellationToken);
        Assert.NotNull(levels);
        Assert.Contains(levels, level => level.GetProperty("id").GetString() == "aube-des-dunes");
        Assert.DoesNotContain(levels, level => level.GetProperty("id").GetString() == "broken-level");
        using var detail = await fixture.Client.GetAsync(new Uri("/api/journey/levels/aube-des-dunes", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, detail.StatusCode);
        using var invalidDetail = await fixture.Client.GetAsync(new Uri("/api/journey/levels/broken-level", UriKind.Relative), TestContext.Current.CancellationToken);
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

        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var user = await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByNameAsync(userName);
        Assert.NotNull(user);
        Assert.True(await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().CheckPasswordAsync(user, password));
        var profile = await scope.ServiceProvider.GetRequiredService<GameDbContext>().Profiles.SingleAsync(candidate => candidate.UserId == user.Id, TestContext.Current.CancellationToken);
        Assert.Equal(userName, profile.DisplayName);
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
        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var stored = await scope.ServiceProvider.GetRequiredService<GameDbContext>().Users
            .Where(user => names.Contains(user.UserName!)).CountAsync(TestContext.Current.CancellationToken);
        Assert.Equal(names.Length, stored);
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

    [Theory]
    [InlineData("", "bio")]
    [InlineData("   ", "bio")]
    [InlineData("0123456789012345678901234567890123", "bio")]
    public async Task ProfilesWithInvalidDisplayNamesAreRejected(string displayName, string bio)
    {
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new { displayName, bio }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ProfilesRejectOversizedBiosAndAcceptValidOnes()
    {
        using var tooLong = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new UpsertProfileRequestDto("Ysé", new string('b', 2049)), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
        using var valid = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new UpsertProfileRequestDto("Ysé", "ok"), TestContext.Current.CancellationToken);
        var profile = await valid.Content.ReadFromJsonAsync<ProfileDto>(TestContext.Current.CancellationToken);
        Assert.Equal(0, profile!.TotalStars);
        Assert.Equal(0, profile.RankedScores);
    }

    [Theory]
    [InlineData(-1, 0, 0, 0)]
    [InlineData(10001, 0, 0, 0)]
    [InlineData(1, 101, 0, 0)]
    [InlineData(1, 0, 101, 0)]
    [InlineData(1, 0, 0, 11)]
    public async Task ScoresOutOfRangeAreRejected(int attempts, int accuracy, int percentage, int stars)
    {
        var request = new SubmitScoreRequestDto("guest", "Voyageur", "nebula-run", "Nebula Run", attempts, accuracy, percentage, stars);
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores", request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task MalformedProfilesReturnBadRequest()
    {
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/profiles", new { displayName = (string?)null, bio = "test" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task AuthenticationEndpointsAreRateLimited()
    {
        using var factory = fixture.Factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["RateLimits:AuthPerMinute"] = "2"
            })));
        using var client = factory.CreateClient();

        var statuses = new List<HttpStatusCode>();
        TimeSpan? retryAfter = null;
        for (var attempt = 0; attempt < 3; attempt++)
        {
            using var response = await client.PostAsJsonAsync("/api/game/auth/login", new { userName = "nobody", password = "wrong-password" }, TestContext.Current.CancellationToken);
            statuses.Add(response.StatusCode);
            retryAfter = response.Headers.RetryAfter?.Delta;
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, statuses[^1]);
        Assert.DoesNotContain(HttpStatusCode.TooManyRequests, statuses.Take(2));
        Assert.NotNull(retryAfter);
        Assert.InRange(retryAfter.Value, TimeSpan.FromSeconds(1), TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task ProductionStartsWithoutAnyConfiguredSecret()
    {
        using var factory = fixture.Factory.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        using var client = factory.CreateClient();
        using var response = await client.GetAsync(new Uri("/health", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task IssuedTokensAuthenticateTheirPlayerUntilTheyExpireOrAreAltered()
    {
        using var registration = await fixture.Client.PostAsJsonAsync("/api/game/auth/register", new AuthRequestDto("token-player", "password123"), TestContext.Current.CancellationToken);
        var auth = await registration.Content.ReadFromJsonAsync<AuthResponseDto>(TestContext.Current.CancellationToken);
        Assert.NotNull(auth);

        var valid = await AuthenticateAsync(auth.Token);
        Assert.True(valid.Succeeded);
        Assert.Equal(auth.Profile.Id, valid.Principal.FindFirstValue(ClaimTypes.NameIdentifier));
        Assert.Equal("token-player", valid.Principal.Identity?.Name);
        Assert.InRange(valid.Properties!.ExpiresUtc!.Value - DateTimeOffset.UtcNow, TimeSpan.FromMinutes(239), TimeSpan.FromMinutes(240));

        Assert.False((await AuthenticateAsync(auth.Token[..^8] + "AAAAAAAA")).Succeeded);

        var expiredIssuer = new BearerTokenIssuer(
            fixture.Factory.Services.GetRequiredService<IOptionsMonitor<BearerTokenOptions>>(), new PastTimeProvider());
        var expired = expiredIssuer.Issue("token-player", PlayerProfile.Create("token-player", null, DateTimeOffset.UtcNow));
        Assert.False((await AuthenticateAsync(expired)).Succeeded);
    }

    private async Task<AuthenticateResult> AuthenticateAsync(string token)
    {
        using var scope = fixture.Factory.Services.CreateScope();
        var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
        context.Request.Headers.Authorization = $"Bearer {token}";
        return await context.AuthenticateAsync().ConfigureAwait(true);
    }

    private sealed class PastTimeProvider : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow.AddDays(-1);
    }
}
