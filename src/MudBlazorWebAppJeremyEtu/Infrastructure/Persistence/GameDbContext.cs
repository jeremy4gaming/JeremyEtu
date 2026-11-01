using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Journey;
using MudBlazorWebAppJeremyEtu.Features.Levels;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Features.Scores;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

internal sealed class GameDbContext(DbContextOptions<GameDbContext> options) : IdentityUserContext<AppUser>(options)
{
    public DbSet<PlayerProfile> Profiles => Set<PlayerProfile>();
    public DbSet<Score> Scores => Set<Score>();
    public DbSet<Level> Levels => Set<Level>();
    public DbSet<LevelObject> LevelObjects => Set<LevelObject>();
    public DbSet<JourneyLevelEntity> JourneyLevels => Set<JourneyLevelEntity>();
    public DbSet<JourneyTerrainPoint> JourneyTerrainPoints => Set<JourneyTerrainPoint>();
    public DbSet<JourneyPickupPoint> JourneyPickupPoints => Set<JourneyPickupPoint>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.ApplyConfigurationsFromAssembly(typeof(GameDbContext).Assembly);
    }
}
