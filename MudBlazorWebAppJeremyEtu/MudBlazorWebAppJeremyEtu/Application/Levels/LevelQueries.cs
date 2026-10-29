using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Application.Levels;

public sealed record GetLevelsQuery;

public sealed record GetLevelQuery(string Id);

public sealed class GetLevelsHandler(ILevelCatalog catalog) : IQueryHandler<GetLevelsQuery, IReadOnlyList<LevelSummaryDto>>
{
    public Task<IReadOnlyList<LevelSummaryDto>> HandleAsync(GetLevelsQuery query, CancellationToken cancellationToken) =>
        catalog.GetAllAsync(cancellationToken);
}

public sealed class GetLevelHandler(ILevelCatalog catalog) : IQueryHandler<GetLevelQuery, LevelDto?>
{
    public Task<LevelDto?> HandleAsync(GetLevelQuery query, CancellationToken cancellationToken) =>
        catalog.GetByIdAsync(query.Id, cancellationToken);
}
