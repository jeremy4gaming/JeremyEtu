using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Levels;

internal sealed class LevelCatalog(GameDbContext db)
{
    public async Task<IReadOnlyList<LevelSummaryDto>> GetAllAsync(CancellationToken cancellationToken) =>
        await db.Levels.AsNoTracking()
            .OrderBy(level => level.Difficulty)
            .ThenBy(level => level.Name)
            .Select(level => new LevelSummaryDto(
                level.Id, level.Name, level.Author, level.Difficulty, level.Length, level.Theme, level.IsPublished, level.UpdatedAtUtc))
            .ToListAsync(cancellationToken).ConfigureAwait(false);

    public async Task<LevelDto?> GetByIdAsync(string id, CancellationToken cancellationToken)
    {
        var metadata = await db.Levels.AsNoTracking()
            .Where(level => level.Id == id)
            .Select(level => new LevelMetadata(
                level.Id, level.Name, level.Author, level.Version, level.Difficulty, level.Length, level.Theme, level.IsPublished, level.UpdatedAtUtc))
            .FirstOrDefaultAsync(cancellationToken).ConfigureAwait(false);
        if (metadata is null)
        {
            return null;
        }

        var objects = await db.LevelObjects.AsNoTracking()
            .Where(item => item.LevelId == id)
            .OrderBy(item => item.Position)
            .Select(item => new LevelObjectDto(
                item.ObjectId, item.Type, item.X, item.Y, item.Width, item.Height, item.Rotation, item.Color, item.Solid, item.Payload, item.ZIndex))
            .ToListAsync(cancellationToken).ConfigureAwait(false);
        return new LevelDto(metadata, objects);
    }
}
