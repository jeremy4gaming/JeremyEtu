using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MudBlazorWebAppJeremyEtu.Application;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Models;

namespace MudBlazorWebAppJeremyEtu.Data;

public sealed class GamePasswordHashing : IPasswordHashing
{
    public string Hash(string userName, string password) => GamePasswordHasher.Hash(userName, password);

    public PasswordCheck Verify(string userName, string storedHash, string password) =>
        GamePasswordHasher.Verify(userName, storedHash, password) switch
        {
            PasswordVerificationResult.Success => PasswordCheck.Succeeded,
            PasswordVerificationResult.SuccessRehashNeeded => PasswordCheck.SucceededRehashNeeded,
            _ => PasswordCheck.Failed
        };
}

public sealed class JwtAccessTokenIssuer(IOptions<GameTokenOptions> tokenOptions) : IAccessTokenIssuer
{
    public string Issue(string userName, Profile profile)
    {
        var options = tokenOptions.Value;
        var tokenHandler = new JwtSecurityTokenHandler();
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.SigningKey));
        var credentials = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, profile.Id),
            new Claim(ClaimTypes.Name, userName),
            new Claim("display_name", profile.DisplayName)
        };

        var token = tokenHandler.CreateJwtSecurityToken(
            issuer: options.Issuer,
            audience: options.Audience,
            subject: new ClaimsIdentity(claims),
            notBefore: DateTime.UtcNow,
            expires: DateTime.UtcNow.AddMinutes(options.TokenMinutes),
            signingCredentials: credentials);

        return tokenHandler.WriteToken(token);
    }
}

public static class GameStorageServices
{
    public static IServiceCollection AddGameStorage(this IServiceCollection services)
    {
        services.AddSingleton<JsonFileStore>();
        services.AddSingleton<LevelRepository>();
        services.AddSingleton<ProfileRepository>();
        services.AddSingleton<ScoreRepository>();
        services.AddSingleton<AuthRepository>();

        services.AddSingleton<ILevelCatalog>(provider => provider.GetRequiredService<LevelRepository>());
        services.AddSingleton<IProfileStore>(provider => provider.GetRequiredService<ProfileRepository>());
        services.AddSingleton<IScoreStore>(provider => provider.GetRequiredService<ScoreRepository>());
        services.AddSingleton<IUserCredentialStore>(provider => provider.GetRequiredService<AuthRepository>());
        services.AddSingleton<IPasswordHashing, GamePasswordHashing>();
        services.AddSingleton<IAccessTokenIssuer, JwtAccessTokenIssuer>();
        return services;
    }
}
