using MudBlazorWebAppJeremyEtu.Domain.Profiles;

namespace MudBlazorWebAppJeremyEtu.Application.Profiles;

public sealed record GetProfilesQuery;

public sealed record GetProfileQuery(string Id);

public sealed record CreateProfileCommand(string DisplayName, string? Bio);

public sealed class GetProfilesHandler(IProfileStore profiles) : IQueryHandler<GetProfilesQuery, IReadOnlyList<Profile>>
{
    public Task<IReadOnlyList<Profile>> HandleAsync(GetProfilesQuery query, CancellationToken cancellationToken) =>
        profiles.GetAllAsync(cancellationToken);
}

public sealed class GetProfileHandler(IProfileStore profiles) : IQueryHandler<GetProfileQuery, Profile?>
{
    public Task<Profile?> HandleAsync(GetProfileQuery query, CancellationToken cancellationToken) =>
        profiles.GetByIdAsync(query.Id, cancellationToken);
}

public sealed class CreateProfileHandler(IProfileStore profiles, TimeProvider time) : ICommandHandler<CreateProfileCommand, Profile>
{
    public async Task<Profile> HandleAsync(CreateProfileCommand command, CancellationToken cancellationToken)
    {
        var profile = Profile.Create(Guid.NewGuid().ToString("N"), command.DisplayName, command.Bio, time.GetUtcNow());
        await profiles.SaveAsync(profile, cancellationToken);
        return profile;
    }
}
