using System.Runtime.InteropServices;

namespace JeremyEtu.Features.Immersive;

/// <summary>
/// Plays a run of Immersive again from its jumps, with the rules of the game (<c>Scripts/immersive/gameplay.ts</c>):
/// the same operations on the same doubles, in the same order. Both ends are equal to the last digit, as
/// <c>tests/shared/races.json</c> checks on every course.
/// </summary>
internal sealed class RaceReplay
{
    private const double Step = 1.0 / 120;
    private const double Gravity = -34;
    private const double JumpSpeed = 15.25;
    private const double RunSpeed = 8.5;
    private const double GroundTop = 1;
    private const double PlayerSize = 1.2;
    // A cube that clips the edge of a block by less than this still lands on it.
    private const double CornerForgiveness = 0.3;
    private const double Lowest = -15;
    private const double Highest = 20;

    private readonly Course _course;
    /// <summary>Pads, rings and portals already touched: each one works once.</summary>
    private readonly bool[] _used;
    private double _x;
    private double _y = GroundTop + (PlayerSize / 2);
    private double _size = PlayerSize;
    private double _speed = RunSpeed;
    private double _velocityY;
    private int _gravityDirection = 1;
    private bool _grounded = true;

    private RaceReplay(Course course)
    {
        _course = course;
        _used = new bool[course.Objects.Length];
    }

    /// <summary>Plays a whole run, from the start of the course to its end or to the first obstacle hit.</summary>
    /// <param name="course">The course, as the player saw it.</param>
    /// <param name="jumps">Steps at which the cube jumped, in order.</param>
    public static RaceResult Play(Course course, IReadOnlyList<int> jumps)
    {
        var run = new RaceReplay(course);
        var (step, next, alive) = (0, 0, true);
        for (; alive && run._x < course.Length; step++)
        {
            if (next < jumps.Count && jumps[next] == step)
            {
                run.Jump();
                next++;
            }

            alive = run.Advance();
        }

        var reached = Math.Min(100, run._x / course.Length * 100);
        // Rounded like Math.round in the browser.
        var percentage = (int)Math.Round(reached, MidpointRounding.AwayFromZero);
        return new RaceResult(percentage, alive, step, run._x, run._y);
    }

    /// <summary>Only from the ground.</summary>
    private void Jump()
    {
        if (!_grounded) return;
        _velocityY = JumpSpeed * _gravityDirection;
        _grounded = false;
    }

    /// <summary>Plays one step: gravity, movement, blocks, then what the cube touches. False when it crashes.</summary>
    private bool Advance()
    {
        var previousY = _y;
        _velocityY += Gravity * _gravityDirection * Step;
        _x += _speed * Step;
        _y += _velocityY * Step;
        _grounded = false;
        if (!Collide(previousY)) return false;
        Touch();
        return _y is > Lowest and < Highest;
    }

    private Bounds Cube => new(_x - (_size / 2), _x + (_size / 2), _y - (_size / 2), _y + (_size / 2));

    private bool Collide(double previousY)
    {
        var cube = Cube;
        foreach (var item in _course.Objects)
        {
            if (item.Kind is CourseObjectKind.Trigger || !cube.Meets(item.Bounds)) continue;
            if (item.Kind is CourseObjectKind.Hazard || !MeetBlock(cube, item.Bounds, previousY)) return false;
        }

        return true;
    }

    /// <summary>Lands on the block or bumps its head against it. False when the cube hits its side.</summary>
    private bool MeetBlock(in Bounds cube, in Bounds block, double previousY)
    {
        var half = _size / 2;
        var upright = _gravityDirection == 1;
        var overlap = Math.Min(cube.Right, block.Right) - Math.Max(cube.Left, block.Left);
        // How deep the feet are in the block, and how deep the head is.
        var feetDepth = upright ? block.Top - cube.Bottom : cube.Top - block.Bottom;
        var headDepth = upright ? cube.Top - block.Bottom : block.Top - cube.Bottom;
        var cameFromAbove = upright ? previousY - half >= block.Top - 0.15 : previousY + half <= block.Bottom + 0.15;
        var falling = _velocityY * _gravityDirection <= 0;

        if (falling && (cameFromAbove || feetDepth <= CornerForgiveness))
        {
            _y = upright ? block.Top + half : block.Bottom - half;
            _velocityY = 0;
            _grounded = true;
            return true;
        }

        if (!falling && headDepth < overlap)
        {
            // The head touches the underside: the jump stops there, the run goes on below.
            _y = upright ? block.Bottom - half : block.Top + half;
            _velocityY = 0;
            return true;
        }

        return false;
    }

    private void Touch()
    {
        var cube = Cube;
        for (var index = 0; index < _course.Objects.Length; index++)
        {
            var item = _course.Objects[index];
            if (item.Effect is not { } effect || _used[index] || !cube.Meets(item.Bounds)) continue;
            _used[index] = true;
            switch (effect.Kind)
            {
                case EffectKind.Bounce:
                    _velocityY = effect.Value * _gravityDirection;
                    break;
                case EffectKind.Speed:
                    _speed = effect.Value;
                    break;
                case EffectKind.Size:
                    _size = effect.Value;
                    break;
                default:
                    _gravityDirection *= -1;
                    _velocityY = 0;
                    break;
            }
        }
    }
}

/// <summary>Where a run ends.</summary>
/// <param name="Percentage">Share of the course, as the players read it.</param>
/// <param name="Finished">True when the cube crossed the finish line.</param>
/// <param name="Steps">Steps of 1/120 s.</param>
/// <param name="X">Position of the centre of the cube.</param>
/// <param name="Y">Height of the centre of the cube.</param>
[StructLayout(LayoutKind.Auto)]
internal readonly record struct RaceResult(int Percentage, bool Finished, int Steps, double X, double Y);
