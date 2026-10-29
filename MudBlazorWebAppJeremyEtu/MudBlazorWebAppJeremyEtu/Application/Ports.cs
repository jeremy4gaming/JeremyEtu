using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Application;

public interface ILevelCatalog
{
    Task<IReadOnlyList<LevelSummaryDto>> GetAllAsync(CancellationToken cancellationToken);
    Task<LevelDto?> GetByIdAsync(string id, CancellationToken cancellationToken);
}

public interface IProfileStore
{
    Task<IReadOnlyList<Profile>> GetAllAsync(CancellationToken cancellationToken);
    Task<Profile?> GetByIdAsync(string id, CancellationToken cancellationToken);
    Task SaveAsync(Profile profile, CancellationToken cancellationToken);
}

public interface IScoreStore
{
    Task<IReadOnlyList<Score>> GetAllAsync(CancellationToken cancellationToken);
    Task SaveAsync(Score score, CancellationToken cancellationToken);
}

public interface IUserCredentialStore
{
    Task<string?> FindPasswordHashAsync(string userName, CancellationToken cancellationToken);
    Task<bool> TryRegisterAsync(string userName, string passwordHash, CancellationToken cancellationToken);
    Task UpdatePasswordHashAsync(string userName, string passwordHash, CancellationToken cancellationToken);
}

public enum PasswordCheck
{
    Failed,
    Succeeded,
    SucceededRehashNeeded
}

public interface IPasswordHashing
{
    string Hash(string userName, string password);
    PasswordCheck Verify(string userName, string storedHash, string password);
}

public interface IAccessTokenIssuer
{
    string Issue(string userName, Profile profile);
}
