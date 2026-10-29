namespace MudBlazorWebAppJeremyEtu.Domain.Profiles;

public sealed class Profile
{
    public const int MaxDisplayNameLength = 32;
    public const int MaxBioLength = 2048;

    private Profile(string id, string displayName, string? bio, int totalStars, int rankedScores, DateTimeOffset joinedAtUtc)
    {
        Id = id;
        DisplayName = displayName;
        Bio = bio;
        TotalStars = totalStars;
        RankedScores = rankedScores;
        JoinedAtUtc = joinedAtUtc;
    }

    public string Id { get; }
    public string DisplayName { get; }
    public string? Bio { get; }
    public int TotalStars { get; }
    public int RankedScores { get; }
    public DateTimeOffset JoinedAtUtc { get; }

    public static Profile Create(string id, string displayName, string? bio, DateTimeOffset joinedAtUtc)
    {
        if (string.IsNullOrWhiteSpace(displayName) || displayName.Length > MaxDisplayNameLength)
        {
            throw new DomainRuleException("Le nom affiché doit contenir entre 1 et 32 caractères.");
        }

        if (bio?.Length > MaxBioLength)
        {
            throw new DomainRuleException("La bio ne peut pas dépasser 2048 caractères.");
        }

        return new Profile(id, displayName, bio, 0, 0, joinedAtUtc);
    }

    public static Profile Restore(string id, string displayName, string? bio, int totalStars, int rankedScores, DateTimeOffset joinedAtUtc) =>
        new(id, displayName, bio, totalStars, rankedScores, joinedAtUtc);
}
