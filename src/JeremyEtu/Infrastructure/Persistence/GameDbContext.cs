using JeremyEtu.Features.Journey;
using JeremyEtu.Features.Levels;
using JeremyEtu.Features.Scores;
using Microsoft.EntityFrameworkCore;

namespace JeremyEtu.Infrastructure.Persistence;

internal sealed class GameDbContext(DbContextOptions<GameDbContext> options) : DbContext(options)
{
    public DbSet<Score> Scores => Set<Score>();
    public DbSet<Level> Levels => Set<Level>();
    public DbSet<LevelObject> LevelObjects => Set<LevelObject>();
    public DbSet<JourneyLevelEntity> JourneyLevels => Set<JourneyLevelEntity>();
    public DbSet<JourneyTerrainPoint> JourneyTerrainPoints => Set<JourneyTerrainPoint>();
    public DbSet<JourneyPickupPoint> JourneyPickupPoints => Set<JourneyPickupPoint>();

    protected override void OnModelCreating(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(GameDbContext).Assembly);
}
