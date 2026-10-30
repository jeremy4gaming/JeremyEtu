using Microsoft.EntityFrameworkCore;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

/// <summary>Applies pending migrations before the app starts serving.</summary>
public sealed class DatabaseInitializer(IServiceScopeFactory scopes, Storage.GameStoragePaths paths, GameContentSeeder seeder) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(paths.DataDirectory);

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        await db.Database.MigrateAsync(cancellationToken);
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken);
        await seeder.SeedAsync(db, cancellationToken);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
