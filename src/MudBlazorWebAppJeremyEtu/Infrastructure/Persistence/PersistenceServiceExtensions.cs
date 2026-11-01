using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

internal static class PersistenceServiceExtensions
{
    public static IServiceCollection AddGamePersistence(this IServiceCollection services)
    {
        services.AddOptions<GameStorageOptions>()
            .BindConfiguration(GameStorageOptions.SectionName)
            .ValidateDataAnnotations()
            .ValidateOnStart();
        services.AddSingleton<GameStoragePaths>();
        services.AddDbContext<GameDbContext>((provider, options) =>
            options.UseSqlite($"Data Source={provider.GetRequiredService<GameStoragePaths>().DatabasePath}"));
        services.AddSingleton<GameContentSeeder>();
        services.AddHostedService<DatabaseInitializer>();
        return services;
    }
}
