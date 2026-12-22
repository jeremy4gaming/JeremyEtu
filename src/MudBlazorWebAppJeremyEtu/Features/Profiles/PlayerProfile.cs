using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Profiles;

internal sealed class PlayerProfile
{
    public const int MaxDisplayNameLength = 32;
    public const int MaxBioLength = 2048;

    public required string Id { get; init; }
    public required string DisplayName { get; set; }
    public string? Bio { get; set; }
    public int TotalStars { get; set; }
    public int RankedScores { get; set; }
    public DateTimeOffset JoinedAtUtc { get; init; }

    /// <summary>Owning account; null for guest profiles created without registering.</summary>
    public string? UserId { get; set; }

    public static PlayerProfile Create(string displayName, string? bio, DateTimeOffset now, string? userId = null) => new()
    {
        Id = Guid.CreateVersion7(now).ToString("N"),
        DisplayName = displayName,
        Bio = bio,
        JoinedAtUtc = now,
        UserId = userId
    };

    public ProfileDto ToDto() => new(Id, DisplayName, Bio, TotalStars, RankedScores, JoinedAtUtc);
}
