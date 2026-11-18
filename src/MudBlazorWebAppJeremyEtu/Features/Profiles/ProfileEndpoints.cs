using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Profiles;

internal static class ProfileEndpoints
{
    extension(IEndpointRouteBuilder endpoints)
    {
        public IEndpointRouteBuilder MapProfileEndpoints()
        {
            var group = endpoints.MapGroup("/api/game/profiles").WithTags("Profiles");

            group.MapGet("/", GetAll);
            group.MapGet("/{id}", GetById);
            group.MapPost("/", Create).RequireRateLimiting(GameRateLimits.Write);

            return endpoints;
        }
    }

    private const int DefaultPageSize = 50;
    private const int MaxPageSize = 200;

    private static async Task<Ok<List<ProfileDto>>> GetAll(GameDbContext db, CancellationToken cancellationToken, int? take = null, int? skip = null) =>
        TypedResults.Ok(await db.Profiles.AsNoTracking()
            .OrderByDescending(profile => profile.TotalStars)
            .ThenBy(profile => profile.DisplayName)
            .ThenBy(profile => profile.Id)
            .Skip(Math.Max(skip ?? 0, 0))
            .Take(Math.Clamp(take ?? DefaultPageSize, 1, MaxPageSize))
            .Select(profile => new ProfileDto(profile.Id, profile.DisplayName, profile.Bio, profile.TotalStars, profile.RankedScores, profile.JoinedAtUtc))
            .ToListAsync(cancellationToken).ConfigureAwait(false));

    private static async Task<Results<Ok<ProfileDto>, NotFound, BadRequest>> GetById(string id, GameDbContext db, CancellationToken cancellationToken)
    {
        if (!GameId.IsValid(id))
        {
            return TypedResults.BadRequest();
        }

        var profile = await db.Profiles.AsNoTracking()
            .Where(candidate => candidate.Id == id)
            .Select(candidate => new ProfileDto(candidate.Id, candidate.DisplayName, candidate.Bio, candidate.TotalStars, candidate.RankedScores, candidate.JoinedAtUtc))
            .FirstOrDefaultAsync(cancellationToken).ConfigureAwait(false);
        return profile is null ? TypedResults.NotFound() : TypedResults.Ok(profile);
    }

    private static async Task<Ok<ProfileDto>> Create(UpsertProfileRequestDto request, GameDbContext db, TimeProvider time, CancellationToken cancellationToken)
    {
        var profile = PlayerProfile.Create(request.DisplayName, request.Bio, time.GetUtcNow());
        db.Profiles.Add(profile);
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return TypedResults.Ok(profile.ToDto());
    }
}
