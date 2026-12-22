using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Scores;

internal static class ScoreEndpoints
{
    extension(IEndpointRouteBuilder endpoints)
    {
        public IEndpointRouteBuilder MapScoreEndpoints()
        {
            var group = endpoints.MapGroup("/api/game/scores").WithTags("Scores");

            group.MapGet("/", GetAll);
            group.MapGet("/level/{levelId}", GetForLevel);
            group.MapPost("/", Submit).RequireRateLimiting(GameRateLimits.Write);

            return endpoints;
        }
    }

    private const int DefaultPageSize = 50;
    private const int MaxPageSize = 200;

    private static async Task<Ok<List<ScoreDto>>> GetAll(GameDbContext db, CancellationToken cancellationToken, int? take = null, int? skip = null) =>
        TypedResults.Ok(await RankedScores(db.Scores.AsNoTracking(), take, skip, cancellationToken).ConfigureAwait(false));

    private static async Task<Ok<List<ScoreDto>>> GetForLevel(string levelId, GameDbContext db, CancellationToken cancellationToken, int? take = null, int? skip = null) =>
        TypedResults.Ok(await RankedScores(db.Scores.AsNoTracking().Where(score => score.LevelId == levelId), take, skip, cancellationToken).ConfigureAwait(false));

    private static Task<List<ScoreDto>> RankedScores(IQueryable<Score> scores, int? take, int? skip, CancellationToken cancellationToken) =>
        scores
            .OrderByDescending(score => score.Percentage)
            .ThenBy(score => score.Attempts)
            .ThenBy(score => score.Id)
            .Skip(Math.Max(skip ?? 0, 0))
            .Take(Math.Clamp(take ?? DefaultPageSize, 1, MaxPageSize))
            .Select(score => new ScoreDto(
                score.Id, score.PlayerId, score.PlayerName, score.LevelId, score.LevelName, score.Attempts,
                score.Accuracy, score.Percentage, score.Stars, score.CompletedAtUtc, score.IsVerified))
            .ToListAsync(cancellationToken);

    private static async Task<Ok<ScoreDto>> Submit(SubmitScoreRequestDto request, GameDbContext db, TimeProvider time, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var score = new Score
        {
            Id = Guid.CreateVersion7(now).ToString("N"),
            PlayerId = request.PlayerId,
            PlayerName = request.PlayerName,
            LevelId = request.LevelId,
            LevelName = request.LevelName,
            Attempts = request.Attempts,
            Accuracy = request.Accuracy,
            Percentage = request.Percentage,
            Stars = request.Stars,
            CompletedAtUtc = now,
            // Client-reported results can be forged, so they are never marked as verified.
            IsVerified = false
        };

        db.Scores.Add(score);
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return TypedResults.Ok(score.ToDto());
    }
}
