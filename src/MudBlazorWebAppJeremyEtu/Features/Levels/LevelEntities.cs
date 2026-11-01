using System.Collections.ObjectModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MudBlazorWebAppJeremyEtu.Contracts;

namespace MudBlazorWebAppJeremyEtu.Features.Levels;

internal sealed class Level
{
    public required string Id { get; init; }
    public required string Name { get; set; }
    public required string Author { get; set; }
    public required string Version { get; set; }
    public int Difficulty { get; set; }
    public double Length { get; set; }
    public required string Theme { get; set; }
    public bool IsPublished { get; set; }
    public DateTimeOffset UpdatedAtUtc { get; set; }

    public Collection<LevelObject> Objects { get; } = [];
}

internal sealed class LevelObject
{
    public required string LevelId { get; init; }
    public int Position { get; init; }
    public required string ObjectId { get; set; }
    public GameObjectType Type { get; set; }
    public float X { get; set; }
    public float Y { get; set; }
    public float Width { get; set; }
    public float Height { get; set; }
    public float Rotation { get; set; }
    public string? Color { get; set; }
    public bool Solid { get; set; }
    public string? Payload { get; set; }
    public int ZIndex { get; set; }
}

internal sealed class LevelConfiguration : IEntityTypeConfiguration<Level>
{
    public void Configure(EntityTypeBuilder<Level> builder)
    {
        builder.HasKey(level => level.Id);
        builder.Property(level => level.Id).HasMaxLength(GameId.MaxLength);
        builder.Property(level => level.Name).IsRequired().HasMaxLength(128);
        builder.Property(level => level.Author).IsRequired().HasMaxLength(64);
        builder.Property(level => level.Version).IsRequired().HasMaxLength(32);
        builder.Property(level => level.Theme).IsRequired().HasMaxLength(64);
        builder.HasIndex(level => new { level.Difficulty, level.Name });
        builder.HasMany(level => level.Objects).WithOne().HasForeignKey(item => item.LevelId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class LevelObjectConfiguration : IEntityTypeConfiguration<LevelObject>
{
    public void Configure(EntityTypeBuilder<LevelObject> builder)
    {
        builder.HasKey(item => new { item.LevelId, item.Position });
        builder.Property(item => item.LevelId).HasMaxLength(GameId.MaxLength);
        builder.Property(item => item.ObjectId).IsRequired().HasMaxLength(64);
        builder.Property(item => item.Type).HasConversion<string>().HasMaxLength(16);
        builder.Property(item => item.Color).HasMaxLength(32);
        builder.Property(item => item.Payload).HasMaxLength(1024);
    }
}
