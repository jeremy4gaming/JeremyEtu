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

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.ApplyConfigurationsFromAssembly(typeof(GameDbContext).Assembly);
    }
}
