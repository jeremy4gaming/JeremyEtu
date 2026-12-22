using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Features.Profiles;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

/// <summary>
/// Issues the access tokens read back by ASP.NET Core's built-in bearer token handler. They are encrypted and
/// signed by Data Protection, so there is no signing key to configure or rotate.
/// </summary>
internal sealed class BearerTokenIssuer(IOptionsMonitor<BearerTokenOptions> options, TimeProvider time)
{
    public string Issue(string userName, PlayerProfile profile)
    {
        var settings = options.Get(BearerTokenDefaults.AuthenticationScheme);
        var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, profile.Id),
                new Claim(ClaimTypes.Name, userName)
            ],
            BearerTokenDefaults.AuthenticationScheme);
        var properties = new AuthenticationProperties { ExpiresUtc = time.GetUtcNow() + settings.BearerTokenExpiration };

        return settings.BearerTokenProtector.Protect(
            new AuthenticationTicket(new ClaimsPrincipal(identity), properties, BearerTokenDefaults.AuthenticationScheme));
    }
}
