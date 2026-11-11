using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Scores;

internal sealed class ScoreConfiguration : IEntityTypeConfiguration<Score>
{
    public void Configure(EntityTypeBuilder<Score> builder)
    {
        builder.HasKey(score => score.Id);
        builder.Property(score => score.Id).HasMaxLength(64);
        builder.Property(score => score.PlayerId).IsRequired().HasMaxLength(64);
        builder.Property(score => score.PlayerName).IsRequired().HasMaxLength(32);
        builder.Property(score => score.LevelId).IsRequired().HasMaxLength(GameId.MaxLength);
        builder.Property(score => score.LevelName).IsRequired().HasMaxLength(128);
        builder.HasIndex(score => new { score.LevelId, score.Percentage, score.Attempts });
        builder.HasIndex(score => new { score.Percentage, score.Attempts, score.Id }).IsDescending(true, false, false);
        builder.HasIndex(score => score.PlayerId);
    }
}
