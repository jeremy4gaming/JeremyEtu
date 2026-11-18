using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

internal static class AuthServiceExtensions
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddGameAuthentication(IHostEnvironment environment)
        {
            services.AddOptions<GameTokenOptions>()
                .BindConfiguration(GameTokenOptions.SectionName)
                .Validate(options => options.HasValidSigningKey(environment.IsDevelopment()),
                    "Configure GameToken__SigningKey with a secret of at least 32 UTF-8 bytes; development keys are forbidden in production.")
                .Validate(options => options.TokenMinutes > 0, "GameToken:TokenMinutes must be positive.")
                .ValidateOnStart();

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

            services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
            services.ConfigureOptions<ConfigureJwtBearerOptions>();
            services.AddAuthorization();
            services.AddSingleton<JwtTokenService>();
            return services;
        }
    }
}
