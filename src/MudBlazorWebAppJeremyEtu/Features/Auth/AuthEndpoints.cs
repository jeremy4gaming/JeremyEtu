using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

public sealed record ApiMessage(string Message);

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/game/auth").WithTags("Auth").RequireRateLimiting(GameRateLimits.Auth);

        group.MapPost("/register", Register);
        group.MapPost("/login", Login);

        return endpoints;
    }

    private static async Task<Results<Ok<AuthResponseDto>, Conflict<ApiMessage>, ValidationProblem>> Register(
        AuthRequestDto request,
        UserManager<AppUser> users,
        GameDbContext db,
        JwtTokenService tokens,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var user = new AppUser { UserName = request.UserName };

        IdentityResult result;
        try
        {
            result = await users.CreateAsync(user, request.Password);
        }
        catch (DbUpdateException)
        {
            // Two concurrent registrations passed the duplicate check; the unique index rejected the second.
            return TypedResults.Conflict(new ApiMessage("User already exists."));
        }

        if (!result.Succeeded)
        {
            if (result.Errors.Any(error => error.Code == nameof(IdentityErrorDescriber.DuplicateUserName)))
            {
                return TypedResults.Conflict(new ApiMessage("User already exists."));
            }

            return TypedResults.ValidationProblem(result.Errors
                .GroupBy(error => error.Code.Contains("Password", StringComparison.Ordinal) ? nameof(AuthRequestDto.Password) : nameof(AuthRequestDto.UserName))
                .ToDictionary(group => group.Key, group => group.Select(error => error.Description).ToArray()));
        }

        var profile = Profile.Create(request.UserName, null, time.GetUtcNow(), user.Id);
        db.Profiles.Add(profile);
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return TypedResults.Ok(new AuthResponseDto(tokens.Issue(request.UserName, profile), profile.ToDto()));
    }

    private static async Task<Results<Ok<AuthResponseDto>, UnauthorizedHttpResult>> Login(
        AuthRequestDto request,
        UserManager<AppUser> users,
        SignInManager<AppUser> signIn,
        GameDbContext db,
        JwtTokenService tokens,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        var user = await users.FindByNameAsync(request.UserName);
        if (user is null)
        {
            return TypedResults.Unauthorized();
        }

        var check = await signIn.CheckPasswordSignInAsync(user, request.Password, lockoutOnFailure: true);
        if (!check.Succeeded)
        {
            return TypedResults.Unauthorized();
        }

        var profile = await db.Profiles.AsNoTracking().FirstOrDefaultAsync(candidate => candidate.UserId == user.Id, cancellationToken);
        if (profile is null)
        {
            profile = Profile.Create(user.UserName!, null, time.GetUtcNow(), user.Id);
            db.Profiles.Add(profile);
            await db.SaveChangesAsync(cancellationToken);
        }

        return TypedResults.Ok(new AuthResponseDto(tokens.Issue(user.UserName!, profile), profile.ToDto()));
    }
}
