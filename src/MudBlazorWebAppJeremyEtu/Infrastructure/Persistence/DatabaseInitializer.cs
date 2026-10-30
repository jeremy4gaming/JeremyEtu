using Microsoft.EntityFrameworkCore;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

/// <summary>Applies pending migrations before the app starts serving, then imports pre-database JSON data once.</summary>
public sealed class DatabaseInitializer(IServiceScopeFactory scopes, Storage.GameStoragePaths paths) : IHostedService
{
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(paths.DataDirectory);

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<GameDbContext>();
        await db.Database.MigrateAsync(cancellationToken);
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;", cancellationToken);

        await scope.ServiceProvider.GetRequiredService<LegacyJsonImporter>().ImportAsync(cancellationToken);
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
