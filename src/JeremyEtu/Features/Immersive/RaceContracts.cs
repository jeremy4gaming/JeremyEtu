using System.ComponentModel.DataAnnotations;

namespace JeremyEtu.Features.Immersive;

internal sealed record ReplayRequestDto(
    [Required, StringLength(GameId.MaxLength), RegularExpression(GameId.Pattern)] string LevelId,
    [Required, MaxLength(ReplayRequestDto.MaxJumps)] IReadOnlyList<int> Jumps)
{
    /// <summary>Far more than the longest course allows.</summary>
    public const int MaxJumps = 500;
}

internal sealed record ReplayDto(int Percentage, bool Finished, int Steps, double X, double Y, double Milliseconds);
