using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

internal sealed record ApiMessage(string Message);

internal static class AuthEndpoints
{
    extension(IEndpointRouteBuilder endpoints)
    {
        public IEndpointRouteBuilder MapAuthEndpoints()
        {
            var group = endpoints.MapGroup("/api/game/auth").WithTags("Auth").RequireRateLimiting(GameRateLimits.Auth);

            group.MapPost("/register", Register);
            group.MapPost("/login", Login);

            return endpoints;
        }
    }

    private static async Task<Results<Ok<AuthResponseDto>, Conflict<ApiMessage>, ValidationProblem>> Register(
        AuthRequestDto request,
        UserManager<AppUser> users,
        GameDbContext db,
        BearerTokenIssuer tokens,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        var transaction = await db.Database.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await using var transactionScope = transaction.ConfigureAwait(false);
        var user = new AppUser { UserName = request.UserName };

        IdentityResult result;
        try
        {
            result = await users.CreateAsync(user, request.Password).ConfigureAwait(false);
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
                .GroupBy(error => error.Code.Contains("Password", StringComparison.Ordinal) ? nameof(AuthRequestDto.Password) : nameof(AuthRequestDto.UserName), StringComparer.Ordinal)
                .ToDictionary(group => group.Key, group => group.Select(error => error.Description).ToArray(), StringComparer.Ordinal));
        }

        var profile = PlayerProfile.Create(request.UserName, null, time.GetUtcNow(), user.Id);
        db.Profiles.Add(profile);
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);

        return TypedResults.Ok(new AuthResponseDto(tokens.Issue(request.UserName, profile), profile.ToDto()));
    }

    private static async Task<Results<Ok<AuthResponseDto>, UnauthorizedHttpResult>> Login(
        AuthRequestDto request,
        UserManager<AppUser> users,
        SignInManager<AppUser> signIn,
        GameDbContext db,
        BearerTokenIssuer tokens,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        var user = await users.FindByNameAsync(request.UserName).ConfigureAwait(false);
        if (user is null)
        {
            return TypedResults.Unauthorized();
        }

        var check = await signIn.CheckPasswordSignInAsync(user, request.Password, lockoutOnFailure: true).ConfigureAwait(false);
        if (!check.Succeeded)
        {
            return TypedResults.Unauthorized();
        }

        var profile = await db.Profiles.AsNoTracking().FirstOrDefaultAsync(candidate => candidate.UserId == user.Id, cancellationToken).ConfigureAwait(false);
        if (profile is null)
        {
            profile = PlayerProfile.Create(user.UserName!, null, time.GetUtcNow(), user.Id);
            db.Profiles.Add(profile);
            await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        }

        return TypedResults.Ok(new AuthResponseDto(tokens.Issue(user.UserName!, profile), profile.ToDto()));
    }
}
