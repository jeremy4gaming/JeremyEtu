using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Identity;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

internal static class AuthServiceExtensions
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddGameAuthentication()
        {
            services.Configure<PasswordHasherOptions>(options => options.IterationCount = 210_000);

            services.AddIdentityCore<AppUser>(options =>
                {
                    options.Password.RequiredLength = 8;
                    options.Password.RequireDigit = false;
                    options.Password.RequireLowercase = false;
                    options.Password.RequireUppercase = false;
                    options.Password.RequireNonAlphanumeric = false;
                    // Existing display-name style account names (spaces, accents) stay valid.
                    options.User.AllowedUserNameCharacters = string.Empty;
                })
                .AddEntityFrameworkStores<GameDbContext>()
                .AddSignInManager();

            services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme)
                .AddBearerToken(options => options.BearerTokenExpiration = TimeSpan.FromHours(4));
            services.AddAuthorization();
            services.AddSingleton<BearerTokenIssuer>();
            return services;
        }
    }
}
