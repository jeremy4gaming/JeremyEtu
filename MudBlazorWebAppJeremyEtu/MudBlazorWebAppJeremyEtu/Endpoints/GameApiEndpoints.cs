using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Models;

namespace MudBlazorWebAppJeremyEtu.Endpoints;

public static class GameApiEndpoints
{
    public static IEndpointRouteBuilder MapGameApi(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/game");

        api.MapGet("/levels", async (LevelRepository repository, CancellationToken cancellationToken) =>
        {
            var levels = await repository.GetAllAsync(cancellationToken);
            return Results.Ok(levels);
        });

        api.MapGet("/levels/{id}", async (string id, LevelRepository repository, CancellationToken cancellationToken) =>
        {
            var level = await repository.GetByIdAsync(id, cancellationToken);
            return level is null ? Results.NotFound() : Results.Ok(level);
        });

        api.MapPost("/levels", async (CreateLevelRequestDto request, LevelRepository repository, CancellationToken cancellationToken) =>
        {
            var level = request.Level with
            {
                Metadata = request.Level.Metadata with
                {
                    Name = request.Name,
                    Theme = request.Theme,
                    Difficulty = request.Difficulty,
                    IsPublished = request.IsPublished,
                    UpdatedAtUtc = DateTimeOffset.UtcNow
                }
            };

            await repository.SaveAsync(level, cancellationToken);
            return Results.Ok(level);
        });

        api.MapGet("/profiles", async (ProfileRepository repository, CancellationToken cancellationToken) =>
        {
            var profiles = await repository.GetAllAsync(cancellationToken);
            return Results.Ok(profiles);
        });

        api.MapGet("/profiles/{id}", async (string id, ProfileRepository repository, CancellationToken cancellationToken) =>
        {
            var profile = await repository.GetByIdAsync(id, cancellationToken);
            return profile is null ? Results.NotFound() : Results.Ok(profile);
        });

        api.MapPost("/profiles", async (UpsertProfileRequestDto request, ProfileRepository repository, CancellationToken cancellationToken) =>
        {
            var profile = new ProfileDto(
                Guid.NewGuid().ToString("N"),
                request.DisplayName,
                request.Bio,
                0,
                0,
                DateTimeOffset.UtcNow);

            await repository.SaveAsync(profile, cancellationToken);
            return Results.Ok(profile);
        });

        api.MapGet("/scores", async (ScoreRepository repository, CancellationToken cancellationToken) =>
        {
            var scores = await repository.GetAllAsync(cancellationToken);
            return Results.Ok(scores);
        });

        api.MapGet("/scores/level/{levelId}", async (string levelId, ScoreRepository repository, CancellationToken cancellationToken) =>
        {
            var scores = await repository.GetByLevelAsync(levelId, cancellationToken);
            return Results.Ok(scores);
        });

        api.MapPost("/scores", async (SubmitScoreRequestDto request, ScoreRepository repository, CancellationToken cancellationToken) =>
        {
            var score = new ScoreDto(
                Guid.NewGuid().ToString("N"),
                request.PlayerId,
                request.PlayerName,
                request.LevelId,
                request.LevelName,
                request.Attempts,
                request.Accuracy,
                request.Percentage,
                request.Stars,
                DateTimeOffset.UtcNow,
                true);

            await repository.SaveAsync(score, cancellationToken);
            return Results.Ok(score);
        });

        api.MapPost("/auth/register", async (AuthRequestDto request, AuthRepository authRepository, ProfileRepository profileRepository, IOptions<GameTokenOptions> tokenOptions, CancellationToken cancellationToken) =>
        {
            var users = await authRepository.GetUsersAsync(cancellationToken) ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (users.ContainsKey(request.UserName))
            {
                return Results.Conflict(new { message = "User already exists." });
            }

            users[request.UserName] = PasswordHash(request.Password);
            await authRepository.SaveUsersAsync(users, cancellationToken);

            var profile = new ProfileDto(
                Guid.NewGuid().ToString("N"),
                request.UserName,
                null,
                0,
                0,
                DateTimeOffset.UtcNow);
            await profileRepository.SaveAsync(profile, cancellationToken);
            return Results.Ok(CreateAuthResponse(request.UserName, profile, tokenOptions.Value));
        });

        api.MapPost("/auth/login", async (AuthRequestDto request, AuthRepository authRepository, ProfileRepository profileRepository, IOptions<GameTokenOptions> tokenOptions, CancellationToken cancellationToken) =>
        {
            var users = await authRepository.GetUsersAsync(cancellationToken) ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!users.TryGetValue(request.UserName, out var storedHash) || storedHash != PasswordHash(request.Password))
            {
                return Results.Unauthorized();
            }

            var profiles = await profileRepository.GetAllAsync(cancellationToken);
            var profile = profiles.FirstOrDefault(profile => profile.DisplayName.Equals(request.UserName, StringComparison.OrdinalIgnoreCase))
                ?? new ProfileDto(Guid.NewGuid().ToString("N"), request.UserName, null, 0, 0, DateTimeOffset.UtcNow);

            return Results.Ok(CreateAuthResponse(request.UserName, profile, tokenOptions.Value));
        });

        return endpoints;
    }

    private static AuthResponseDto CreateAuthResponse(string userName, ProfileDto profile, GameTokenOptions options)
    {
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

        return new AuthResponseDto(tokenHandler.WriteToken(token), profile);
    }

    private static string PasswordHash(string password)
    {
        var bytes = Encoding.UTF8.GetBytes(password);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
    }
}
