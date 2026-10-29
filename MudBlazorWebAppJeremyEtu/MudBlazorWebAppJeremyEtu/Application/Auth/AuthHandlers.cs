using MudBlazorWebAppJeremyEtu.Domain.Profiles;

namespace MudBlazorWebAppJeremyEtu.Application.Auth;

public enum AuthStatus
{
    Succeeded,
    UserExists,
    InvalidCredentials
}

public sealed record AuthResult(AuthStatus Status, string? Token = null, Profile? Profile = null);

public sealed record RegisterCommand(string UserName, string Password);

public sealed record LoginCommand(string UserName, string Password);

public sealed class RegisterHandler(
    IUserCredentialStore credentials,
    IProfileStore profiles,
    IPasswordHashing passwordHashing,
    IAccessTokenIssuer tokens,
    TimeProvider time) : ICommandHandler<RegisterCommand, AuthResult>
{
    public async Task<AuthResult> HandleAsync(RegisterCommand command, CancellationToken cancellationToken)
    {
        var hash = passwordHashing.Hash(command.UserName, command.Password);
        if (!await credentials.TryRegisterAsync(command.UserName, hash, cancellationToken))
        {
            return new AuthResult(AuthStatus.UserExists);
        }

        var profile = Profile.Create(Guid.NewGuid().ToString("N"), command.UserName, null, time.GetUtcNow());
        await profiles.SaveAsync(profile, cancellationToken);
        return new AuthResult(AuthStatus.Succeeded, tokens.Issue(command.UserName, profile), profile);
    }
}

public sealed class LoginHandler(
    IUserCredentialStore credentials,
    IProfileStore profiles,
    IPasswordHashing passwordHashing,
    IAccessTokenIssuer tokens,
    TimeProvider time) : ICommandHandler<LoginCommand, AuthResult>
{
    public async Task<AuthResult> HandleAsync(LoginCommand command, CancellationToken cancellationToken)
    {
        var storedHash = await credentials.FindPasswordHashAsync(command.UserName, cancellationToken);
        if (storedHash is null)
        {
            return new AuthResult(AuthStatus.InvalidCredentials);
        }

        var check = passwordHashing.Verify(command.UserName, storedHash, command.Password);
        if (check == PasswordCheck.Failed)
        {
            return new AuthResult(AuthStatus.InvalidCredentials);
        }

        if (check == PasswordCheck.SucceededRehashNeeded)
        {
            await credentials.UpdatePasswordHashAsync(command.UserName, passwordHashing.Hash(command.UserName, command.Password), cancellationToken);
        }

        var profile = (await profiles.GetAllAsync(cancellationToken))
            .FirstOrDefault(candidate => candidate.DisplayName.Equals(command.UserName, StringComparison.OrdinalIgnoreCase))
            ?? Profile.Create(Guid.NewGuid().ToString("N"), command.UserName, null, time.GetUtcNow());

        return new AuthResult(AuthStatus.Succeeded, tokens.Issue(command.UserName, profile), profile);
    }
}
