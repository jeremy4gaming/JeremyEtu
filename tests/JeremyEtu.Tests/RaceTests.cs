using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using JeremyEtu.Features.Immersive;
using Microsoft.Extensions.DependencyInjection;

namespace JeremyEtu.Tests;

/// <summary>A run played by the game itself, and the place where it ends (<c>tools/shared-races.ts</c>).</summary>
public sealed record SharedRace(string Course, IReadOnlyList<int> Button, int Steps, bool Finished, double X, double Y, int Percentage)
{
    private static readonly string File = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../shared/races.json"));

    public static IReadOnlyList<SharedRace> All { get; } =
        JsonElement.Parse(System.IO.File.ReadAllText(File)).GetProperty("races").Deserialize<SharedRace[]>(JsonSerializerOptions.Web)!;

    public static SharedRace ToTheEnd(string course) => All.First(race => race.Finished && race.Course == course);
}

public sealed class RaceTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    /// <summary>The rules exist twice, in TypeScript for the game and in C# for the server. Not one digit may differ.</summary>
    [Fact]
    public async Task EveryRunEndsAtTheSamePlaceInTheBrowserAndOnTheServer()
    {
        await using var scope = fixture.Factory.Services.CreateAsyncScope();
        var courses = scope.ServiceProvider.GetRequiredService<CourseStore>();
        Assert.True(SharedRace.All.Count >= 54);
        foreach (var race in SharedRace.All)
        {
            var course = await courses.FindAsync(race.Course, TestContext.Current.CancellationToken);
            Assert.NotNull(course);
            Assert.Equal(new RaceResult(race.Percentage, race.Finished, race.Steps, race.X, race.Y), RaceReplay.Play(course, race.Button));
        }
    }

    [Fact]
    public async Task ARunCanBeCheckedWithoutKeepingItsScore()
    {
        var race = SharedRace.ToTheEnd("storm-rush");
        var honest = await ReplayAsync("storm-rush", race.Button);
        Assert.Equal((100, true, race.Steps), (honest.Percentage, honest.Finished, honest.Steps));

        // Without its first press, or with its moves in the wrong order, the same run crashes.
        Assert.False((await ReplayAsync("storm-rush", [.. race.Button.Skip(2)])).Finished);
        Assert.False((await ReplayAsync("storm-rush", [.. race.Button.Reverse()])).Finished);
        // Nobody jumps in the air: a press in the middle of the first jump changes nothing.
        var (down, up) = (race.Button[0], race.Button[1]);
        var twice = await ReplayAsync("storm-rush", [down, up, up + 5, up + 8, .. race.Button.Skip(2)]);
        Assert.Equal(honest with { Milliseconds = 0 }, twice with { Milliseconds = 0 });

        var scores = await fixture.Client.GetFromJsonAsync<ScoreDto[]>("/api/immersive/scores/level/storm-rush", TestContext.Current.CancellationToken);
        Assert.Empty(scores!);
    }

    [Theory]
    [InlineData("""{"levelId":"unknown-level","button":[]}""")]
    [InlineData("""{"levelId":"../storm-rush","button":[]}""")]
    [InlineData("""{"levelId":"storm-rush"}""")]
    [InlineData("""{"levelId":"storm-rush","button":[1.5]}""")]
    [InlineData("""{"levelId":"storm-rush","button":"all"}""")]
    public async Task ARunThatMakesNoSenseIsRefused(string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");
        using var response = await fixture.Client.PostAsync(new Uri("/api/immersive/replays", UriKind.Relative), content, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private async Task<ReplayDto> ReplayAsync(string course, IReadOnlyList<int> button)
    {
        using var response = await fixture.Client.PostAsJsonAsync("/api/immersive/replays", new ReplayRequestDto(course, button), TestContext.Current.CancellationToken).ConfigureAwait(true);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ReplayDto>(TestContext.Current.CancellationToken).ConfigureAwait(true))!;
    }
}
