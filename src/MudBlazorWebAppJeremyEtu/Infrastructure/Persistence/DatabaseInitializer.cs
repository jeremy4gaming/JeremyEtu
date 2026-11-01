using Microsoft.EntityFrameworkCore;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

/// <summary>Applies pending migrations before the app starts serving.</summary>
internal sealed class DatabaseInitializer(IServiceScopeFactory scopes, Storage.GameStoragePaths paths, GameContentSeeder seeder) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(paths.DataDirectory);

        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        await db.Database.MigrateAsync(cancellationToken).ConfigureAwait(false);
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken).ConfigureAwait(false);
        await seeder.SeedAsync(db, cancellationToken).ConfigureAwait(false);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
