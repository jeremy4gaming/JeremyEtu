using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Application;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;
using MudBlazorWebAppJeremyEtu.Models;

namespace MudBlazorWebAppJeremyEtu.Data;

public sealed class LevelRepository : ILevelCatalog
{
    private readonly JsonFileStore _store;
    private readonly GameStorageOptions _options;

    public LevelRepository(JsonFileStore store, IOptions<GameStorageOptions> options)
    {
        _store = store;
        _options = options.Value;
    }

    public async Task<IReadOnlyList<LevelSummaryDto>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        var levels = await _store.ReadFolderAsync<LevelDto>(_options.LevelsFolder, cancellationToken);
        return levels
            .Select(level => new LevelSummaryDto(
                level.Metadata.Id,
                level.Metadata.Name,
                level.Metadata.Author,
                level.Metadata.Difficulty,
                level.Metadata.Length,
                level.Metadata.Theme,
                level.Metadata.IsPublished,
                level.Metadata.UpdatedAtUtc))
            .OrderBy(level => level.Difficulty)
            .ThenBy(level => level.Name)
            .ToArray();
    }

    public Task<LevelDto?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        return _store.ReadAsync<LevelDto>(Path.Combine(_options.LevelsFolder, $"{id}.json"), cancellationToken);
    }

    public Task SaveAsync(LevelDto level, CancellationToken cancellationToken = default)
    {
        return _store.WriteAsync(Path.Combine(_options.LevelsFolder, $"{level.Metadata.Id}.json"), level, cancellationToken);
    }
}

public sealed class ProfileRepository : IProfileStore
{
    private readonly JsonFileStore _store;
    private readonly GameStorageOptions _options;

    public ProfileRepository(JsonFileStore store, IOptions<GameStorageOptions> options)
    {
        _store = store;
        _options = options.Value;
    }

    public async Task<IReadOnlyList<Profile>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        var profiles = await _store.ReadFolderAsync<ProfileDto>(_options.ProfilesFolder, cancellationToken);
        return profiles.Select(profile => profile.ToDomain()).ToArray();
    }

    public async Task<Profile?> GetByIdAsync(string id, CancellationToken cancellationToken = default)
    {
        var profile = await _store.ReadAsync<ProfileDto>(Path.Combine(_options.ProfilesFolder, $"{id}.json"), cancellationToken);
        return profile?.ToDomain();
    }

    public Task SaveAsync(Profile profile, CancellationToken cancellationToken = default)
        => _store.WriteAsync(Path.Combine(_options.ProfilesFolder, $"{profile.Id}.json"), profile.ToDto(), cancellationToken);
}

public sealed class ScoreRepository : IScoreStore
{
    private readonly JsonFileStore _store;
    private readonly GameStorageOptions _options;

    public ScoreRepository(JsonFileStore store, IOptions<GameStorageOptions> options)
    {
        _store = store;
        _options = options.Value;
    }

    public async Task<IReadOnlyList<Score>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        var scores = await _store.ReadFolderAsync<ScoreDto>(_options.ScoresFolder, cancellationToken);
        return scores.Select(score => score.ToDomain()).ToArray();
    }

    public Task SaveAsync(Score score, CancellationToken cancellationToken = default)
        => _store.WriteAsync(Path.Combine(_options.ScoresFolder, $"{score.Id}.json"), score.ToDto(), cancellationToken);
}

public sealed class AuthRepository : IUserCredentialStore
{
    private readonly JsonFileStore _store;
    private readonly GameStorageOptions _options;
    private readonly SemaphoreSlim _usersLock = new(1, 1);

    public AuthRepository(JsonFileStore store, IOptions<GameStorageOptions> options)
    {
        _store = store;
        _options = options.Value;
    }

    public Task<Dictionary<string, string>?> GetUsersAsync(CancellationToken cancellationToken = default)
        => _store.ReadAsync<Dictionary<string, string>>(Path.Combine(_options.AuthFolder, "users.json"), cancellationToken);

    public Task SaveUsersAsync(Dictionary<string, string> users, CancellationToken cancellationToken = default)
        => _store.WriteAsync(Path.Combine(_options.AuthFolder, "users.json"), users, cancellationToken);

    public async Task<string?> FindPasswordHashAsync(string userName, CancellationToken cancellationToken = default)
    {
        var users = await GetUsersAsync(cancellationToken) ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        return users.TryGetValue(userName, out var passwordHash) ? passwordHash : null;
    }

    Task<bool> IUserCredentialStore.TryRegisterAsync(string userName, string passwordHash, CancellationToken cancellationToken)
        => TryRegisterAsync(userName, passwordHash, cancellationToken);

    Task IUserCredentialStore.UpdatePasswordHashAsync(string userName, string passwordHash, CancellationToken cancellationToken)
        => UpdatePasswordHashAsync(userName, passwordHash, cancellationToken);

    public async Task<bool> TryRegisterAsync(string userName, string passwordHash, CancellationToken cancellationToken = default)
    {
        await _usersLock.WaitAsync(cancellationToken);
        try
        {
            var users = await GetUsersAsync(cancellationToken) ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (users.ContainsKey(userName)) return false;
            users[userName] = passwordHash;
            await SaveUsersAsync(users, cancellationToken);
            return true;
        }
        finally
        {
            _usersLock.Release();
        }
    }

    public async Task UpdatePasswordHashAsync(string userName, string passwordHash, CancellationToken cancellationToken = default)
    {
        await _usersLock.WaitAsync(cancellationToken);
        try
        {
            // Re-read under the lock; upgrading an old password must not overwrite
            // a user registered since the login first read this document.
            var users = await GetUsersAsync(cancellationToken);
            if (users is null || !users.ContainsKey(userName)) return;
            users[userName] = passwordHash;
            await SaveUsersAsync(users, cancellationToken);
        }
        finally
        {
            _usersLock.Release();
        }
    }
}
