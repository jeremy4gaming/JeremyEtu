using System.Buffers.Binary;
using System.Collections.Immutable;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Microsoft.Extensions.Caching.Memory;

namespace JeremyEtu.Features.Immersive;

/// <summary>What the rules need of a level: coins never change a run.</summary>
internal sealed class Course
{
    /// <summary>A course is looked at by stretches of this length.</summary>
    private const double Stretch = 8;
    /// <summary>Beyond each end of a stretch: more than half a vehicle and one step.</summary>
    private const double Margin = 2;

    private readonly ImmutableArray<CourseObject>[] _stretches;

    private Course(double length, ImmutableArray<CourseObject> objects)
    {
        (Length, ObjectCount, Version) = (length, objects.Length, VersionOf(length, objects));
        _stretches = [.. Enumerable.Range(0, (int)Math.Ceiling(length / Stretch) + 1).Select(index =>
        {
            var left = (index * Stretch) - Margin;
            var right = ((index + 1) * Stretch) + Margin;
            return objects.Where(item => item.Bounds.Right > left && item.Bounds.Left < right).ToImmutableArray();
        })];
    }

    public double Length { get; }

    public int ObjectCount { get; }

    /// <summary>Another number as soon as a run can end differently: a score is only worth something on the course where it was made.</summary>
    public int Version { get; }

    public static Course From(LevelDto level) => new(level.Length,
        [.. level.Objects.Where(item => item.Type is not (GameObjectType.Coin or GameObjectType.BigCoin)).Select(CourseObject.From)]);

    /// <summary>The objects that a vehicle at this distance can touch, in the order of the course.</summary>
    public ImmutableArray<CourseObject> Around(double x)
    {
        var index = (int)Math.Floor(x / Stretch);
        return index >= 0 && index < _stretches.Length ? _stretches[index] : [];
    }

    private static int VersionOf(double length, ImmutableArray<CourseObject> objects)
    {
        using var content = new MemoryStream();
        using var writer = new BinaryWriter(content);
        writer.Write(length);
        foreach (var (_, type, bounds, value) in objects)
        {
            writer.Write(type.ToString());
            foreach (var number in (ReadOnlySpan<double>)[bounds.Left, bounds.Right, bounds.Bottom, bounds.Top, value])
            {
                writer.Write(number);
            }
        }

        writer.Flush();
        return BinaryPrimitives.ReadInt32LittleEndian(SHA256.HashData(content.ToArray()));
    }
}

[StructLayout(LayoutKind.Auto)]
internal readonly record struct Bounds(double Left, double Right, double Bottom, double Top)
{
    public bool Meets(in Bounds other) => Left < other.Right && Right > other.Left && Bottom < other.Top && Top > other.Bottom;
}

/// <summary>An object of the course, as the rules see it.</summary>
internal sealed record CourseObject(int Index, GameObjectType Type, Bounds Bounds, double Value)
{
    public static CourseObject From(LevelObjectDto item, int index) => new(index, item.Type, BoundsOf(item), item.Value ?? 0);

    /// <summary>What hurts is smaller than it looks: a cube that brushes it goes on.</summary>
    private static Bounds BoundsOf(LevelObjectDto item)
    {
        var box = new Bounds(item.X, item.X + item.Width, item.Y, item.Y + item.Height);
        switch (item.Type)
        {
            case GameObjectType.Spike:
            case GameObjectType.Stalactite:
                // A row of spikes is as wide as it has spikes.
                var inset = item.Height * 0.3;
                box = box with { Left = box.Left + inset, Right = box.Right - inset };
                return item.Type is GameObjectType.Spike ? box with { Top = box.Top - inset } : box with { Bottom = box.Bottom + inset };
            case GameObjectType.Saw:
                var edge = item.Width * 0.15;
                return new(box.Left + edge, box.Right - edge, box.Bottom + edge, box.Top - edge);
            case GameObjectType.SpeedPortal:
            case GameObjectType.SizePortal:
            case GameObjectType.GravityPortal:
            case GameObjectType.CubePortal:
            case GameObjectType.ShipPortal:
            case GameObjectType.BallPortal:
            case GameObjectType.DartPortal:
            case GameObjectType.SaucerPortal:
            case GameObjectType.BoltPortal:
                // Nobody goes over a portal, or under it: past its middle, a run is what the course says.
                var middle = item.X + (item.Width / 2);
                return new(middle, middle, double.NegativeInfinity, double.PositiveInfinity);
            default:
                return box;
        }
    }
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
