using System.Diagnostics;
using JeremyEtu.Contracts;
using JeremyEtu.Infrastructure.Http;
using Microsoft.AspNetCore.Http.HttpResults;

namespace JeremyEtu.Features.Races;

internal static class RaceEndpoints
{
    extension(IEndpointRouteBuilder endpoints)
    {
        /// <summary>The check of a score, without the score: the page « Sous le capot » sends it true and false runs.</summary>
        public void MapRaceEndpoints() =>
            endpoints.MapPost("/api/game/replays", Replay).WithTags("Races").RequireRateLimiting(GameRateLimits.Write);
    }

    private static async Task<Results<Ok<ReplayDto>, ValidationProblem>> Replay(ReplayRequestDto request, CourseStore courses, CancellationToken cancellationToken)
    {
        if (await courses.FindAsync(request.LevelId, cancellationToken).ConfigureAwait(false) is not { } course)
        {
            return UnknownLevel();
        }

        var start = Stopwatch.GetTimestamp();
        var (percentage, finished, steps, x, y) = RaceReplay.Play(course, request.Jumps);
        var elapsed = Stopwatch.GetElapsedTime(start);
        return TypedResults.Ok(new ReplayDto(percentage, finished, steps, x, y, Math.Round(elapsed.TotalMilliseconds, 3)));
    }

    public static ValidationProblem UnknownLevel() => TypedResults.ValidationProblem(new Dictionary<string, string[]>(StringComparer.Ordinal)
    {
        [nameof(ReplayRequestDto.LevelId)] = ["Unknown level."]
    });
}
