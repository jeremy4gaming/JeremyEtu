using Microsoft.AspNetCore.Http.HttpResults;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Levels;

internal static class LevelEndpoints
{
    public static IEndpointRouteBuilder MapLevelEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/game/levels").WithTags("Levels").CacheOutput(Infrastructure.Http.HttpServiceExtensions.LevelsCachePolicy);

        group.MapGet("/", async Task<Ok<IReadOnlyList<LevelSummaryDto>>> (LevelCatalog catalog, CancellationToken cancellationToken) =>
            TypedResults.Ok(await catalog.GetAllAsync(cancellationToken).ConfigureAwait(false)));

        group.MapGet("/{id}", async Task<Results<Ok<LevelDto>, NotFound, BadRequest>> (string id, LevelCatalog catalog, CancellationToken cancellationToken) =>
        {
            if (!GameId.IsValid(id))
            {
                return TypedResults.BadRequest();
            }

            var level = await catalog.GetByIdAsync(id, cancellationToken).ConfigureAwait(false);
            return level is null ? TypedResults.NotFound() : TypedResults.Ok(level);
        });

        return endpoints;
    }
}
