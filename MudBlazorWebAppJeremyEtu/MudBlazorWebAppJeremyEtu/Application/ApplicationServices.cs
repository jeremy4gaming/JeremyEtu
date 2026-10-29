using MudBlazorWebAppJeremyEtu.Application.Auth;
using MudBlazorWebAppJeremyEtu.Application.Levels;
using MudBlazorWebAppJeremyEtu.Application.Presence;
using MudBlazorWebAppJeremyEtu.Application.Profiles;
using MudBlazorWebAppJeremyEtu.Application.Scores;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Application;

public static class ApplicationServices
{
    public static IServiceCollection AddGameApplication(this IServiceCollection services)
    {
        services.AddSingleton<PlayerPresenceRegistry>();

        services.AddSingleton<IQueryHandler<GetLevelsQuery, IReadOnlyList<LevelSummaryDto>>, GetLevelsHandler>();
        services.AddSingleton<IQueryHandler<GetLevelQuery, LevelDto?>, GetLevelHandler>();

        services.AddSingleton<IQueryHandler<GetProfilesQuery, IReadOnlyList<Profile>>, GetProfilesHandler>();
        services.AddSingleton<IQueryHandler<GetProfileQuery, Profile?>, GetProfileHandler>();
        services.AddSingleton<ICommandHandler<CreateProfileCommand, Profile>, CreateProfileHandler>();

        services.AddSingleton<IQueryHandler<GetScoresQuery, IReadOnlyList<Score>>, GetScoresHandler>();
        services.AddSingleton<IQueryHandler<GetLevelScoresQuery, IReadOnlyList<Score>>, GetLevelScoresHandler>();
        services.AddSingleton<ICommandHandler<SubmitScoreCommand, Score>, SubmitScoreHandler>();

        services.AddSingleton<ICommandHandler<RegisterCommand, AuthResult>, RegisterHandler>();
        services.AddSingleton<ICommandHandler<LoginCommand, AuthResult>, LoginHandler>();
        return services;
    }
}
