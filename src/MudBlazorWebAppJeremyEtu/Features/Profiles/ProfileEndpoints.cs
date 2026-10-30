using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Profiles;

public static class ProfileEndpoints
{
    public static IEndpointRouteBuilder MapProfileEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/game/profiles").WithTags("Profiles");

        group.MapGet("/", GetAll);
        group.MapGet("/{id}", GetById);
        group.MapPost("/", Create).RequireRateLimiting(GameRateLimits.Write);

        return endpoints;
    }

    private static async Task<Ok<List<ProfileDto>>> GetAll(GameDbContext db, CancellationToken cancellationToken)
    {
        var profiles = await db.Profiles.AsNoTracking().ToListAsync(cancellationToken);
        return TypedResults.Ok(profiles.ConvertAll(profile => profile.ToDto()));
    }

    private static async Task<Results<Ok<ProfileDto>, NotFound, BadRequest>> GetById(string id, GameDbContext db, CancellationToken cancellationToken)
    {
        if (!GameId.IsValid(id))
        {
            return TypedResults.BadRequest();
        }

        var profile = await db.Profiles.AsNoTracking().FirstOrDefaultAsync(candidate => candidate.Id == id, cancellationToken);
        return profile is null ? TypedResults.NotFound() : TypedResults.Ok(profile.ToDto());
    }

    private static async Task<Ok<ProfileDto>> Create(UpsertProfileRequestDto request, GameDbContext db, TimeProvider time, CancellationToken cancellationToken)
    {
        var profile = Profile.Create(request.DisplayName, request.Bio, time.GetUtcNow());
        db.Profiles.Add(profile);
        await db.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(profile.ToDto());
    }
}
