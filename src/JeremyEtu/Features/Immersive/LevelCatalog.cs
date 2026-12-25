using JeremyEtu.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace JeremyEtu.Features.Immersive;

internal sealed class LevelCatalog(GameDbContext db)
{
    public async Task<IReadOnlyList<LevelSummaryDto>> GetAllAsync(CancellationToken cancellationToken) =>
        await db.Levels.AsNoTracking()
            .OrderBy(level => level.Difficulty)
            .ThenBy(level => level.Name)
            .Select(level => new LevelSummaryDto(level.Id, level.Name, level.Difficulty))
            .ToListAsync(cancellationToken).ConfigureAwait(false);

    public Task<LevelDto?> GetByIdAsync(string id, CancellationToken cancellationToken) =>
        db.Levels.AsNoTracking()
            .Where(level => level.Id == id)
            .Select(level => new LevelDto(level.Id, level.Name, level.Difficulty, level.Length, level.Theme,
                level.Objects.OrderBy(item => item.Position)
                    .Select(item => new LevelObjectDto(item.Type, item.X, item.Y, item.Width, item.Height, item.Color, item.Value))
                    .ToList()))
            .FirstOrDefaultAsync(cancellationToken);
}
