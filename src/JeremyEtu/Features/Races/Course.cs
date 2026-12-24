using System.Collections.Immutable;
using System.Runtime.InteropServices;
using System.Text.Json;
using JeremyEtu.Contracts;
using JeremyEtu.Features.Levels;
using JeremyEtu.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace JeremyEtu.Features.Races;

/// <summary>What the rules need of a level: coins and decorations never change a run.</summary>
internal sealed record Course(string Name, int Difficulty, double Length, ImmutableArray<CourseObject> Objects);

internal enum CourseObjectKind
{
    Block,
    Hazard,
    Trigger
}

internal enum EffectKind
{
    Bounce,
    Speed,
    Size,
    GravityFlip
}

[StructLayout(LayoutKind.Auto)]
internal readonly record struct Effect(EffectKind Kind, double Value = 0);

[StructLayout(LayoutKind.Auto)]
internal readonly record struct Bounds(double Left, double Right, double Bottom, double Top)
{
    public bool Meets(in Bounds other) => Left < other.Right && Right > other.Left && Bottom < other.Top && Top > other.Bottom;
}

internal sealed record CourseObject(CourseObjectKind Kind, Bounds Bounds, Effect? Effect)
{
    /// <summary>Null for an object without any effect on a run.</summary>
    public static CourseObject? From(LevelObject item) => item.Type switch
    {
        GameObjectType.Block when item.Solid => new(CourseObjectKind.Block, Box(item), Effect: null),
        GameObjectType.Spike => new(CourseObjectKind.Hazard, Inset(Box(item), side: item.Width * 0.18, bottom: 0, top: item.Height * 0.08), Effect: null),
        GameObjectType.Saw => new(CourseObjectKind.Hazard, Inset(Box(item), item.Width * 0.1, item.Width * 0.1, item.Width * 0.1), Effect: null),
        GameObjectType.Pad => new(CourseObjectKind.Trigger, Box(item), new(EffectKind.Bounce, PayloadOf(item).Boost ?? 15.25 + 3)),
        GameObjectType.Ring => new(CourseObjectKind.Trigger, Box(item), new(EffectKind.Bounce, PayloadOf(item).Boost ?? 15.25 + 2)),
        GameObjectType.Portal => new(CourseObjectKind.Trigger, Box(item), Portal(PayloadOf(item))),
        _ => null
    };

    private static Bounds Box(LevelObject item) => new(item.X, item.X + item.Width, item.Y, item.Y + item.Height);

    /// <summary>Spikes and saws are smaller than they look: a cube that brushes them goes on.</summary>
    private static Bounds Inset(Bounds box, double side, double bottom, double top) =>
        new(box.Left + side, box.Right - side, box.Bottom + bottom, box.Top - top);

    private static Effect Portal(Payload payload) => payload.PortalType switch
    {
        "Speed" => new(EffectKind.Speed, payload.Speed ?? 8.5 * 1.35),
        "Size" => new(EffectKind.Size, payload.Size ?? 0.8),
        _ => new(EffectKind.GravityFlip)
    };

    private static Payload PayloadOf(LevelObject item) =>
        string.IsNullOrEmpty(item.Payload) ? new() : JsonSerializer.Deserialize<Payload>(item.Payload, JsonSerializerOptions.Web) ?? new();

    private sealed record Payload(string? PortalType = null, double? Speed = null, double? Size = null, double? Boost = null);
}

/// <summary>Courses ready to be played, read once from the database: they only change when the site starts.</summary>
internal sealed class CourseStore(GameDbContext db, IMemoryCache cache)
{
    public async Task<Course?> FindAsync(string levelId, CancellationToken cancellationToken)
    {
        var key = $"course:{levelId}";
        if (cache.TryGetValue(key, out Course? known)) return known;

        var level = await db.Levels.AsNoTracking()
            .Include(candidate => candidate.Objects.OrderBy(item => item.Position))
            .FirstOrDefaultAsync(candidate => candidate.Id == levelId, cancellationToken).ConfigureAwait(false);
        // Unknown names are not kept: anyone can invent as many as they want.
        return level is null
            ? null
            : cache.Set(key, new Course(level.Name, level.Difficulty, level.Length, [.. level.Objects.Select(CourseObject.From).OfType<CourseObject>()]));
    }
}
