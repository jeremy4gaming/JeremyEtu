using System.Collections.Immutable;
using System.Runtime.InteropServices;
using Microsoft.Extensions.Caching.Memory;

namespace JeremyEtu.Features.Immersive;

/// <summary>What the rules need of a level: coins, signs and gems never change a run.</summary>
internal sealed record Course(double Length, ImmutableArray<CourseObject> Objects)
{
    public static Course From(LevelDto level) => new(level.Length, [.. level.Objects.Select(CourseObject.From).OfType<CourseObject>()]);
}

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
internal readonly record struct Effect(EffectKind Kind, double Value);

[StructLayout(LayoutKind.Auto)]
internal readonly record struct Bounds(double Left, double Right, double Bottom, double Top)
{
    public bool Meets(in Bounds other) => Left < other.Right && Right > other.Left && Bottom < other.Top && Top > other.Bottom;
}

internal sealed record CourseObject(CourseObjectKind Kind, Bounds Bounds, Effect? Effect)
{
    /// <summary>Null for an object without any effect on a run.</summary>
    public static CourseObject? From(LevelObjectDto item) => item.Type switch
    {
        GameObjectType.Block => new(CourseObjectKind.Block, Box(item), Effect: null),
        GameObjectType.Spike => new(CourseObjectKind.Hazard, Inset(Box(item), side: item.Width * 0.18, bottom: 0, top: item.Height * 0.08), Effect: null),
        GameObjectType.Saw => new(CourseObjectKind.Hazard, Inset(Box(item), item.Width * 0.1, item.Width * 0.1, item.Width * 0.1), Effect: null),
        GameObjectType.Pad or GameObjectType.Ring => Trigger(item, EffectKind.Bounce),
        GameObjectType.SpeedPortal => Trigger(item, EffectKind.Speed),
        GameObjectType.SizePortal => Trigger(item, EffectKind.Size),
        GameObjectType.GravityPortal => Trigger(item, EffectKind.GravityFlip),
        _ => null
    };

    private static Bounds Box(LevelObjectDto item) => new(item.X, item.X + item.Width, item.Y, item.Y + item.Height);

    /// <summary>Spikes and saws are smaller than they look: a cube that brushes them goes on.</summary>
    private static Bounds Inset(Bounds box, double side, double bottom, double top) =>
        new(box.Left + side, box.Right - side, box.Bottom + bottom, box.Top - top);

    private static CourseObject Trigger(LevelObjectDto item, EffectKind effect) =>
        new(CourseObjectKind.Trigger, Box(item), new(effect, item.Value ?? 0));
}

/// <summary>Courses ready to be played, read once from the database: they only change when the site starts.</summary>
internal sealed class CourseStore(LevelCatalog catalog, IMemoryCache cache)
{
    public async Task<Course?> FindAsync(string levelId, CancellationToken cancellationToken)
    {
        var key = $"course:{levelId}";
        if (cache.TryGetValue(key, out Course? known)) return known;

        // Unknown names are not kept: anyone can invent as many as they want.
        return await catalog.GetByIdAsync(levelId, cancellationToken).ConfigureAwait(false) is { } level
            ? cache.Set(key, Course.From(level))
            : null;
    }
}
