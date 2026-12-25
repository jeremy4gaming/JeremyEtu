using System.ComponentModel.DataAnnotations;

namespace JeremyEtu.Features.Immersive;

internal sealed record ReplayRequestDto(
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Required, MaxLength(ReplayRequestDto.MaxMoves)] IReadOnlyList<int> Button)
{
    /// <summary>Far more than the longest course asks for.</summary>
    public const int MaxMoves = 4000;
}

internal sealed record ReplayDto(int Percentage, bool Finished, int Steps, double X, double Y, double Milliseconds);
