using JeremyEtu.Infrastructure.Http;
using JeremyEtu.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace JeremyEtu.Features.Immersive;

internal static class ScoreEndpoints
{
    private const int DefaultPageSize = 50;
    private const int MaxPageSize = 200;

    extension(IEndpointRouteBuilder endpoints)
    {
        public void MapScoreEndpoints()
        {
            var group = endpoints.MapGroup("/api/immersive/scores").WithTags("Scores");

            group.MapGet("/level/{levelId}", GetForLevel);
            group.MapPost("/", Submit).RequireRateLimiting(GameRateLimits.Write);
        }
    }

    /// <summary>One line per player: their best run on the course, as it is now. What was run before a change stays in the database.</summary>
    private static async Task<Ok<List<ScoreDto>>> GetForLevel(
        string levelId, GameDbContext db, CourseStore courses, CancellationToken cancellationToken, int? take = null, int? skip = null)
    {
        var version = (await courses.FindAsync(levelId, cancellationToken).ConfigureAwait(false))?.Version;
        var scores = db.Scores.AsNoTracking().Where(score => score.LevelId == levelId && score.CourseVersion == version);
#pragma warning disable CA1309 // Translated to SQL, where an ordinal overload does not exist.
        var bests = scores.Where(score => !scores.Any(other =>
            other.PlayerName == score.PlayerName
            && (other.Percentage > score.Percentage
                || (other.Percentage == score.Percentage && other.Attempts < score.Attempts)
                || (other.Percentage == score.Percentage && other.Attempts == score.Attempts && string.Compare(other.Id, score.Id) < 0))));
#pragma warning restore CA1309
        return TypedResults.Ok(await bests
            .OrderByDescending(score => score.Percentage)
            .ThenBy(score => score.Attempts)
            .ThenBy(score => score.Id)
            .Skip(Math.Max(skip ?? 0, 0))
            .Take(Math.Clamp(take ?? DefaultPageSize, 1, MaxPageSize))
            .Select(score => new ScoreDto(score.PlayerName, score.Attempts, score.Percentage))
            .ToListAsync(cancellationToken).ConfigureAwait(false));
    }

    private static async Task<Results<Ok<ScoreDto>, ValidationProblem>> Submit(
        SubmitScoreRequestDto request, GameDbContext db, CourseStore courses, TimeProvider time, CancellationToken cancellationToken)
    {
        if (await courses.FindAsync(request.LevelId, cancellationToken).ConfigureAwait(false) is not { } course)
        {
            return RaceEndpoints.UnknownLevel();
        }

        var now = time.GetUtcNow();
        var score = new Score
        {
            Id = Guid.CreateVersion7(now).ToString("N"),
            PlayerName = PlayerName.Normalize(request.PlayerName),
            LevelId = request.LevelId,
            CourseVersion = course.Version,
            Attempts = request.Attempts,
            Percentage = RaceReplay.Play(course, request.Button).Percentage,
            CompletedAtUtc = now
        };

        db.Scores.Add(score);
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return TypedResults.Ok(score.ToDto());
    }
}
