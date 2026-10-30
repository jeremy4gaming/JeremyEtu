using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Features.Scores;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

public sealed class GameDbContext(DbContextOptions<GameDbContext> options) : IdentityUserContext<AppUser>(options)
{
    public DbSet<Profile> Profiles => Set<Profile>();
    public DbSet<Score> Scores => Set<Score>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(GameDbContext).Assembly);
    }
}
