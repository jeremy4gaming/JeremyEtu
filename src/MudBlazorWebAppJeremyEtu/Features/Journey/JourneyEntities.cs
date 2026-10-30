using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Journey;

public sealed class JourneyLevelEntity
{
    public required string Id { get; init; }
    public required string Name { get; set; }
    public string Subtitle { get; set; } = string.Empty;
    public required string Biome { get; set; }
    public required string SkyTop { get; set; }
    public required string SkyBottom { get; set; }
    public required string DistantColor { get; set; }
    public required string MidColor { get; set; }
    public required string GroundColor { get; set; }
    public required string AccentColor { get; set; }
    public int Difficulty { get; set; }
    public double Length { get; set; }

    public List<JourneyTerrainPoint> Terrain { get; } = [];
    public List<JourneyPickupPoint> Pickups { get; } = [];
}

public sealed class JourneyTerrainPoint
{
    public required string LevelId { get; init; }
    public int Position { get; init; }
    public double X { get; set; }
    public double Y { get; set; }
}

public sealed class JourneyPickupPoint
{
    public required string LevelId { get; init; }
    public int Position { get; init; }
    public double X { get; set; }
    public double Y { get; set; }
}

public sealed class JourneyLevelConfiguration : IEntityTypeConfiguration<JourneyLevelEntity>
{
    public void Configure(EntityTypeBuilder<JourneyLevelEntity> builder)
    {
        builder.ToTable("JourneyLevels");
        builder.HasKey(level => level.Id);
        builder.Property(level => level.Id).HasMaxLength(JourneyLevelSchema.MaxIdLength);
        builder.Property(level => level.Name).IsRequired().HasMaxLength(128);
        builder.Property(level => level.Subtitle).IsRequired().HasMaxLength(256);
        builder.Property(level => level.Biome).IsRequired().HasMaxLength(64);
        builder.Property(level => level.SkyTop).IsRequired().HasMaxLength(7);
        builder.Property(level => level.SkyBottom).IsRequired().HasMaxLength(7);
        builder.Property(level => level.DistantColor).IsRequired().HasMaxLength(7);
        builder.Property(level => level.MidColor).IsRequired().HasMaxLength(7);
        builder.Property(level => level.GroundColor).IsRequired().HasMaxLength(7);
        builder.Property(level => level.AccentColor).IsRequired().HasMaxLength(7);
        builder.HasIndex(level => new { level.Difficulty, level.Id });
        builder.HasMany(level => level.Terrain).WithOne().HasForeignKey(point => point.LevelId).OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(level => level.Pickups).WithOne().HasForeignKey(point => point.LevelId).OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class JourneyTerrainPointConfiguration : IEntityTypeConfiguration<JourneyTerrainPoint>
{
    public void Configure(EntityTypeBuilder<JourneyTerrainPoint> builder)
    {
        builder.ToTable("JourneyTerrainPoints");
        builder.HasKey(point => new { point.LevelId, point.Position });
        builder.Property(point => point.LevelId).HasMaxLength(JourneyLevelSchema.MaxIdLength);
    }
}

public sealed class JourneyPickupPointConfiguration : IEntityTypeConfiguration<JourneyPickupPoint>
{
    public void Configure(EntityTypeBuilder<JourneyPickupPoint> builder)
    {
        builder.ToTable("JourneyPickupPoints");
        builder.HasKey(point => new { point.LevelId, point.Position });
        builder.Property(point => point.LevelId).HasMaxLength(JourneyLevelSchema.MaxIdLength);
    }
}
