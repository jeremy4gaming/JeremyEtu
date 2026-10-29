using MudBlazorWebAppJeremyEtu.Application;
using MudBlazorWebAppJeremyEtu.Application.Auth;
using MudBlazorWebAppJeremyEtu.Application.Levels;
using MudBlazorWebAppJeremyEtu.Application.Profiles;
using MudBlazorWebAppJeremyEtu.Application.Scores;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Domain;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Endpoints;

public static class GameApiEndpoints
{
    public static IEndpointRouteBuilder MapGameApi(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/game");

        api.MapGet("/levels", async (IQueryHandler<GetLevelsQuery, IReadOnlyList<LevelSummaryDto>> handler, CancellationToken cancellationToken) =>
            Results.Ok(await handler.HandleAsync(new GetLevelsQuery(), cancellationToken)));

        api.MapGet("/levels/{id}", async (string id, IQueryHandler<GetLevelQuery, LevelDto?> handler, CancellationToken cancellationToken) =>
        {
            if (!GameId.IsValid(id)) return Results.BadRequest();
            var level = await handler.HandleAsync(new GetLevelQuery(id), cancellationToken);
            return level is null ? Results.NotFound() : Results.Ok(level);
        });

        api.MapGet("/profiles", async (IQueryHandler<GetProfilesQuery, IReadOnlyList<Profile>> handler, CancellationToken cancellationToken) =>
        {
            var profiles = await handler.HandleAsync(new GetProfilesQuery(), cancellationToken);
            return Results.Ok(profiles.Select(profile => profile.ToDto()));
        });

        api.MapGet("/profiles/{id}", async (string id, IQueryHandler<GetProfileQuery, Profile?> handler, CancellationToken cancellationToken) =>
        {
            if (!GameId.IsValid(id)) return Results.BadRequest();
            var profile = await handler.HandleAsync(new GetProfileQuery(id), cancellationToken);
            return profile is null ? Results.NotFound() : Results.Ok(profile.ToDto());
        });

        api.MapPost("/profiles", async (UpsertProfileRequestDto request, ICommandHandler<CreateProfileCommand, Profile> handler, CancellationToken cancellationToken) =>
        {
            try
            {
                var profile = await handler.HandleAsync(new CreateProfileCommand(request.DisplayName, request.Bio), cancellationToken);
                return Results.Ok(profile.ToDto());
            }
            catch (DomainRuleException)
            {
                return Results.BadRequest();
            }
        });

        api.MapGet("/scores", async (IQueryHandler<GetScoresQuery, IReadOnlyList<Score>> handler, CancellationToken cancellationToken) =>
        {
            var scores = await handler.HandleAsync(new GetScoresQuery(), cancellationToken);
            return Results.Ok(scores.Select(score => score.ToDto()));
        });

        api.MapGet("/scores/level/{levelId}", async (string levelId, IQueryHandler<GetLevelScoresQuery, IReadOnlyList<Score>> handler, CancellationToken cancellationToken) =>
        {
            var scores = await handler.HandleAsync(new GetLevelScoresQuery(levelId), cancellationToken);
            return Results.Ok(scores.Select(score => score.ToDto()));
        });

        api.MapPost("/scores", async (SubmitScoreRequestDto request, ICommandHandler<SubmitScoreCommand, Score> handler, CancellationToken cancellationToken) =>
        {
            try
            {
                var score = await handler.HandleAsync(new SubmitScoreCommand(
                    request.PlayerId,
                    request.PlayerName,
                    request.LevelId,
                    request.LevelName,
                    request.Attempts,
                    request.Accuracy,
                    request.Percentage,
                    request.Stars), cancellationToken);
                return Results.Ok(score.ToDto());
            }
            catch (DomainRuleException)
            {
                return Results.BadRequest();
            }
        });

        api.MapPost("/auth/register", async (AuthRequestDto request, ICommandHandler<RegisterCommand, AuthResult> handler, CancellationToken cancellationToken) =>
        {
            if (!GameInputValidation.IsValidAuthRequest(request, registering: true)) return Results.BadRequest();
            var result = await handler.HandleAsync(new RegisterCommand(request.UserName, request.Password), cancellationToken);
            return ToAuthHttpResult(result);
        });

        api.MapPost("/auth/login", async (AuthRequestDto request, ICommandHandler<LoginCommand, AuthResult> handler, CancellationToken cancellationToken) =>
        {
            if (!GameInputValidation.IsValidAuthRequest(request, registering: false)) return Results.BadRequest();
            var result = await handler.HandleAsync(new LoginCommand(request.UserName, request.Password), cancellationToken);
            return ToAuthHttpResult(result);
        });

        return endpoints;
    }

    private static IResult ToAuthHttpResult(AuthResult result) => result.Status switch
    {
        AuthStatus.Succeeded => Results.Ok(new AuthResponseDto(result.Token!, result.Profile!.ToDto())),
        AuthStatus.UserExists => Results.Conflict(new { message = "User already exists." }),
        _ => Results.Unauthorized()
    };
}
