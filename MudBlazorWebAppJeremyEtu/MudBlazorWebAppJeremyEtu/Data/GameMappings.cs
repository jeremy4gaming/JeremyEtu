using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Domain.Profiles;
using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Data;

public static class GameMappings
{
    public static ProfileDto ToDto(this Profile profile) =>
        new(profile.Id, profile.DisplayName, profile.Bio, profile.TotalStars, profile.RankedScores, profile.JoinedAtUtc);

    public static Profile ToDomain(this ProfileDto dto) =>
        Profile.Restore(dto.Id, dto.DisplayName, dto.Bio, dto.TotalStars, dto.RankedScores, dto.JoinedAtUtc);

    public static ScoreDto ToDto(this Score score) =>
        new(score.Id, score.PlayerId, score.PlayerName, score.LevelId, score.LevelName, score.Attempts, score.Accuracy, score.Percentage, score.Stars, score.CompletedAtUtc, score.IsVerified);

    public static Score ToDomain(this ScoreDto dto) =>
        Score.Restore(dto.Id, dto.PlayerId, dto.PlayerName, dto.LevelId, dto.LevelName, dto.Attempts, dto.Accuracy, dto.Percentage, dto.Stars, dto.CompletedAtUtc, dto.IsVerified);
}
