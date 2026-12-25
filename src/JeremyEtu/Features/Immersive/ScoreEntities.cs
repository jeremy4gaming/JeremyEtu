using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace JeremyEtu.Features.Immersive;

/// <summary>A run kept for the ranking of its course.</summary>
internal sealed class Score
{
    public required string Id { get; init; }
    public required string PlayerName { get; init; }
    public required string LevelId { get; init; }
    /// <summary><see cref="Course.Version"/> on the day of the run; 0 for the runs that came before it was kept.</summary>
    public int CourseVersion { get; init; }
    public int Attempts { get; init; }
    public int Percentage { get; init; }
    public DateTimeOffset CompletedAtUtc { get; init; }

    public ScoreDto ToDto() => new(PlayerName, Attempts, Percentage);
}

internal sealed class ScoreConfiguration : IEntityTypeConfiguration<Score>
{
    public void Configure(EntityTypeBuilder<Score> builder)
    {
        builder.HasKey(score => score.Id);
        builder.Property(score => score.Id).HasMaxLength(64);
        builder.Property(score => score.PlayerName).IsRequired().HasMaxLength(PlayerName.MaxLength);
        builder.Property(score => score.LevelId).IsRequired().HasMaxLength(GameId.MaxLength);
        builder.HasIndex(score => new { score.LevelId, score.CourseVersion, score.Percentage, score.Attempts });
    }
}
