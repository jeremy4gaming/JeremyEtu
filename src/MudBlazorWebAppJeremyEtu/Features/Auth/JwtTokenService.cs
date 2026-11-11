using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using MudBlazorWebAppJeremyEtu.Features.Profiles;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

internal sealed class JwtTokenService(IOptions<GameTokenOptions> options, TimeProvider time)
{
    private readonly JsonWebTokenHandler _handler = new();
    private readonly SigningCredentials _credentials = new(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(options.Value.SigningKey)), SecurityAlgorithms.HmacSha256);

    public string Issue(string userName, PlayerProfile profile)
    {
        var settings = options.Value;
        var now = time.GetUtcNow();
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = settings.Issuer,
            Audience = settings.Audience,
            Subject = new ClaimsIdentity(
            [
                new Claim(JwtRegisteredClaimNames.Sub, profile.Id),
                new Claim(JwtRegisteredClaimNames.Name, userName),
                new Claim("display_name", profile.DisplayName)
            ]),
            NotBefore = now.UtcDateTime,
            Expires = now.AddMinutes(settings.TokenMinutes).UtcDateTime,
            SigningCredentials = _credentials
        };

        return _handler.CreateToken(descriptor);
    }
}
