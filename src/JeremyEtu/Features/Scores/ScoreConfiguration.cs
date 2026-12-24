using JeremyEtu.Contracts;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace JeremyEtu.Features.Scores;

internal sealed class ScoreConfiguration : IEntityTypeConfiguration<Score>
{
    public void Configure(EntityTypeBuilder<Score> builder)
    {
        builder.HasKey(score => score.Id);
        builder.Property(score => score.Id).HasMaxLength(64);
        builder.Property(score => score.PlayerName).IsRequired().HasMaxLength(PlayerName.MaxLength);
        builder.Property(score => score.LevelId).IsRequired().HasMaxLength(GameId.MaxLength);
        builder.HasIndex(score => new { score.LevelId, score.Percentage, score.Attempts });
    }
}
