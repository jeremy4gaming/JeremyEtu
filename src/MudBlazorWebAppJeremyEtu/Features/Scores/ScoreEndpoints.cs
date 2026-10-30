using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Scores;

public static class ScoreEndpoints
{
    public static IEndpointRouteBuilder MapScoreEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/game/scores").WithTags("Scores");

        group.MapGet("/", GetAll);
        group.MapGet("/level/{levelId}", GetForLevel);
        group.MapPost("/", Submit).RequireRateLimiting(GameRateLimits.Write);

        return endpoints;
    }

    private static async Task<Ok<List<ScoreDto>>> GetAll(GameDbContext db, CancellationToken cancellationToken)
    {
        var scores = await db.Scores.AsNoTracking().ToListAsync(cancellationToken);
        return TypedResults.Ok(scores.ConvertAll(score => score.ToDto()));
    }

    private static async Task<Ok<List<ScoreDto>>> GetForLevel(string levelId, GameDbContext db, CancellationToken cancellationToken)
    {
        var scores = await db.Scores.AsNoTracking()
            .Where(score => score.LevelId == levelId)
            .OrderByDescending(score => score.Percentage)
            .ThenBy(score => score.Attempts)
            .ToListAsync(cancellationToken);
        return TypedResults.Ok(scores.ConvertAll(score => score.ToDto()));
    }

    private static async Task<Ok<ScoreDto>> Submit(SubmitScoreRequestDto request, GameDbContext db, TimeProvider time, CancellationToken cancellationToken)
    {
        var score = new Score
        {
            Id = Guid.NewGuid().ToString("N"),
            PlayerId = request.PlayerId,
            PlayerName = request.PlayerName,
            LevelId = request.LevelId,
            LevelName = request.LevelName,
            Attempts = request.Attempts,
            Accuracy = request.Accuracy,
            Percentage = request.Percentage,
            Stars = request.Stars,
            CompletedAtUtc = time.GetUtcNow(),
            // Client-reported results can be forged, so they are never marked as verified.
            IsVerified = false
        };

        db.Scores.Add(score);
        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(score.ToDto());
    }
}
