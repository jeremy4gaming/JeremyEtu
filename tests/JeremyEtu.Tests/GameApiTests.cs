using System.Data.Common;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using JeremyEtu.Components;
using JeremyEtu.Contracts;
using JeremyEtu.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace JeremyEtu.Tests;

public sealed class GameApiFixture : IDisposable
{
    private readonly WebApplicationFactory<App> _baseFactory;

    public string StorageRoot { get; } = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));
    internal WebApplicationFactory<App> Factory { get; }
    public HttpClient Client { get; }

    public GameApiFixture()
    {
        var projectRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../src/JeremyEtu"));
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

        _baseFactory = new WebApplicationFactory<App>();
        Factory = _baseFactory.WithWebHostBuilder(builder =>
        {
            builder.UseContentRoot(projectRoot);
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GameStorage:ContentPath"] = StorageRoot,
                ["GameStorage:DataPath"] = StorageRoot,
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
        new Uri("/api/game/levels/..%5Cnebula-run", UriKind.Relative),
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

    /// <summary>The output cache can make visitors wait for the same answer: the one who left then cancelled it for all.</summary>
    [Fact]
    public async Task AVisitorWhoLeavesNeverTakesTheOthersWithThem()
    {
        var reads = new HeldReads(expected: 2);
        using var factory = fixture.Factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.ConfigureDbContext<GameDbContext>(options => options.AddInterceptors(reads))));
        using var client = factory.CreateClient();
        var level = new Uri("/api/game/levels/nebula-run", UriKind.Relative);
        using var leaving = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);

        reads.Hold();
        var left = client.GetAsync(level, leaving.Token);
        var stayed = client.GetAsync(level, TestContext.Current.CancellationToken);
        await reads.Started.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        await leaving.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => left);
        reads.Release();

        using var response = await stayed;
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task TheServerPlaysARunAgainToFindItsScore()
    {
        var request = new SubmitScoreRequestDto("Voyageur", "nebula-run", 1, SharedRace.ToTheEnd("nebula-run").Jumps);
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores", request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var score = await response.Content.ReadFromJsonAsync<ScoreDto>(TestContext.Current.CancellationToken);
        Assert.Equal(new ScoreDto("Voyageur", 1, 100), score);
        using var invalid = await fixture.Client.PostAsJsonAsync("/api/game/scores", request with { LevelId = "unknown-level" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
    }

    [Fact]
    public async Task OnlyTheJumpsDecideTheResultOfAScore()
    {
        // What a forger would add to the request is ignored, and the invisible characters of the name are removed.
        var forged = new { playerName = "Vo\u200Bya\u0007geur", levelId = "nebula-run", attempts = 3, jumps = Array.Empty<int>(), percentage = 100, finished = true };
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores", forged, TestContext.Current.CancellationToken);
        var score = await response.Content.ReadFromJsonAsync<ScoreDto>(TestContext.Current.CancellationToken);
        Assert.Equal(("Voyageur", 3), (score!.PlayerName, score.Attempts));
        Assert.InRange(score.Percentage, 1, 99);
    }

    [Theory]
    [InlineData("  Jérémy   B  ", "Jérémy B")]
    [InlineData("\u200B\u200D", "Invité")]
    [InlineData("Zoé 🚀", "Zoé 🚀")]
    [InlineData(null, "Invité")]
    public void PlayerNamesLoseTheirInvisibleCharacters(string? name, string expected) => Assert.Equal(expected, PlayerName.Normalize(name));

    [Fact]
    public void PlayerNamesAreNeverCutInTheMiddleOfAnEmoji() =>
        Assert.Equal(new string('x', 31), PlayerName.Normalize(new string('x', 31) + "🚀"));

    [Theory]
    [InlineData(0, 0)]
    [InlineData(10001, 0)]
    [InlineData(1, ReplayRequestDto.MaxJumps + 1)]
    public async Task ScoresOutOfRangeAreRejected(int attempts, int jumps)
    {
        var request = new SubmitScoreRequestDto("Voyageur", "nebula-run", attempts, [.. Enumerable.Range(0, jumps)]);
        using var response = await fixture.Client.PostAsJsonAsync("/api/game/scores", request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task TooManyRunsInAMinuteAreRefusedForAWhile()
    {
        using var factory = fixture.Factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["RateLimits:WritePerMinute"] = "2"
            })));
        using var client = factory.CreateClient();

        var statuses = new List<HttpStatusCode>();
        TimeSpan? retryAfter = null;
        for (var attempt = 0; attempt < 3; attempt++)
        {
            using var response = await client.PostAsJsonAsync("/api/game/replays", new ReplayRequestDto("nebula-run", []), TestContext.Current.CancellationToken);
            statuses.Add(response.StatusCode);
            retryAfter = response.Headers.RetryAfter?.Delta;
        }

        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.OK, HttpStatusCode.TooManyRequests], statuses);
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

    /// <summary>Stops the reads of the database until the test lets them go.</summary>
    private sealed class HeldReads(int expected) : DbCommandInterceptor
    {
        private readonly TaskCompletionSource _started = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _released = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private volatile bool _held;
        private int _count;

        public Task Started => _started.Task;

        public void Hold() => _held = true;

        public void Release() => _released.SetResult();

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            if (_held)
            {
                if (Interlocked.Increment(ref _count) == expected) _started.SetResult();
                await _released.Task.WaitAsync(cancellationToken).ConfigureAwait(false);
            }

            return result;
        }
    }
}
