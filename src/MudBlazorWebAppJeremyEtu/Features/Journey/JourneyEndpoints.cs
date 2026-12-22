using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Journey;

internal sealed record JourneyLevelSummary(string Id, string Name, string Subtitle, string Biome, int Difficulty, string AccentColor);

internal static class JourneyEndpoints
{
    extension(IEndpointRouteBuilder endpoints)
    {
        public IEndpointRouteBuilder MapJourneyEndpoints()
        {
            var group = endpoints.MapGroup("/api/journey").WithTags("Journey").CacheOutput(HttpServiceExtensions.LevelsCachePolicy).WithPublicCache(60);

            group.MapGet("/levels", async Task<Ok<List<JourneyLevelSummary>>> (GameDbContext db, CancellationToken cancellationToken) =>
                TypedResults.Ok(await db.JourneyLevels.AsNoTracking()
                    .OrderBy(level => level.Difficulty)
                    .ThenBy(level => level.Id)
                    .Select(level => new JourneyLevelSummary(level.Id, level.Name, level.Subtitle, level.Biome, level.Difficulty, level.AccentColor))
                    .ToListAsync(cancellationToken).ConfigureAwait(false)));

            group.MapGet("/levels/{id}", async Task<Results<Ok<JourneyLevel>, NotFound, BadRequest>> (string id, GameDbContext db, CancellationToken cancellationToken) =>
            {
                if (!JourneyLevelSchema.IsValidId(id))
                {
                    return TypedResults.BadRequest();
                }

                var header = await db.JourneyLevels.AsNoTracking()
                    .Where(level => level.Id == id)
                    .Select(level => new
                    {
                        level.Id,
                        level.Name,
                        level.Subtitle,
                        level.Biome,
                        level.SkyTop,
                        level.SkyBottom,
                        level.DistantColor,
                        level.MidColor,
                        level.GroundColor,
                        level.AccentColor,
                        level.Difficulty,
                        level.Length
                    })
                    .FirstOrDefaultAsync(cancellationToken).ConfigureAwait(false);
                if (header is null)
                {
                    return TypedResults.NotFound();
                }

                var terrain = await db.JourneyTerrainPoints.AsNoTracking()
                    .Where(point => point.LevelId == id)
                    .OrderBy(point => point.Position)
                    .Select(point => new JourneyPoint(point.X, point.Y))
                    .ToListAsync(cancellationToken).ConfigureAwait(false);
                var pickups = await db.JourneyPickupPoints.AsNoTracking()
                    .Where(point => point.LevelId == id)
                    .OrderBy(point => point.Position)
                    .Select(point => new JourneyPickup(point.X, point.Y))
                    .ToListAsync(cancellationToken).ConfigureAwait(false);

                return TypedResults.Ok(new JourneyLevel(
                    header.Id, header.Name, header.Subtitle, header.Biome, header.SkyTop, header.SkyBottom, header.DistantColor,
                    header.MidColor, header.GroundColor, header.AccentColor, header.Difficulty, header.Length, terrain, pickups));
            });

            return endpoints;
        }
    }
}
