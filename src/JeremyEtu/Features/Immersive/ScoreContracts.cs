using System.ComponentModel.DataAnnotations;

namespace JeremyEtu.Features.Immersive;

/// <summary>A line of the ranking of a course.</summary>
internal sealed record ScoreDto(string PlayerName, int Attempts, int Percentage);

/// <summary>Only what the server cannot know. It works out the result by itself, by playing the run again.</summary>
/// <param name="PlayerName">Name shown in the ranking.</param>
/// <param name="LevelId">Course of the run.</param>
/// <param name="Attempts">Tries on this course, this one included.</param>
/// <param name="Button">Steps at which the button goes down, then up, in turn.</param>
internal sealed record SubmitScoreRequestDto(
    [Required, StringLength(Features.PlayerName.MaxLength)] string PlayerName,
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Range(1, 10000)] int Attempts,
    [Required, MaxLength(ReplayRequestDto.MaxMoves)] IReadOnlyList<int> Button);
