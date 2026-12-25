using System.Collections.Immutable;
using System.Runtime.InteropServices;

namespace JeremyEtu.Features.Immersive;

/// <summary>
/// Plays a run of Immersive again from its button, with the rules of the game (<c>Scripts/immersive/gameplay.ts</c>):
/// the same operations on the same doubles, in the same order. Both ends are equal to the last digit, as
/// <c>tests/shared/races.json</c> checks on every course.
/// </summary>
internal sealed class RaceReplay
{
    /// <summary>In beats: no rule knows the tempo of the song.</summary>
    private const double Step = 1.0 / 60;
    private const double Cube = 1;
    private const double RunSpeed = 4;
    private const double Gravity = 18;
    /// <summary>A jump lands one beat after it left.</summary>
    private const double JumpSpeed = 9.075;
    /// <summary>Share of its weight that a ship climbs with, and sinks with.</summary>
    private const double Wings = 0.5;
    private const double ShipSpeed = 4.5;
    /// <summary>Share of its weight that a saucer falls with. One hop per beat keeps it at the same height.</summary>
    private const double Float = 2.0 / 3;
    private const double HopSpeed = 6.1;
    /// <summary>A press a little too early still counts: a quarter of a beat.</summary>
    private const int Patience = 15;
    // A vehicle that clips the edge of a block by less than this slides over it.
    private const double CornerForgiveness = 0.3;
    private const double Lowest = -12;
    private const double Highest = 40;

    private readonly Course _course;
    /// <summary>Pads, rings and portals already used: each one works once.</summary>
    private readonly bool[] _used;
    private double _x;
    private double _y = Cube / 2;
    private double _size = Cube;
    private double _speed = RunSpeed;
    private double _velocityY;
    private double _gravityDirection = 1;
    private bool _grounded = true;
    private Vehicle _vehicle = Vehicle.Cube;
    private bool _held;
    /// <summary>Steps during which the last press still waits for something to do.</summary>
    private int _asked;

    private RaceReplay(Course course)
    {
        _course = course;
        _used = new bool[course.ObjectCount];
    }

    private enum Vehicle
    {
        Cube,
        Ship,
        Ball,
        Dart,
        Saucer,
        Bolt
    }

    /// <summary>Plays a whole run, from the start of the course to its end or to the first obstacle hit.</summary>
    /// <param name="course">The course, as the player saw it.</param>
    /// <param name="button">Steps at which the button goes down, then up, in turn.</param>
    public static RaceResult Play(Course course, IReadOnlyList<int> button)
    {
        var run = new RaceReplay(course);
        var (step, next, alive) = (0, 0, true);
        for (; alive && run._x < course.Length; step++)
        {
            for (; next < button.Count && button[next] == step; next++) run.MoveButton();
            alive = run.Advance(course.Around(run._x));
        }

        var reached = Math.Min(100, run._x / course.Length * 100);
        // Rounded like Math.round in the browser.
        var percentage = (int)Math.Round(reached, MidpointRounding.AwayFromZero);
        return new RaceResult(percentage, alive, step, run._x, run._y);
    }

    private void MoveButton()
    {
        _held = !_held;
        if (_held) _asked = Patience;
    }

    /// <summary>Plays one step: the button, the movement, the blocks, then what the vehicle touches. False when it crashes.</summary>
    private bool Advance(ImmutableArray<CourseObject> objects)
    {
        Steer(objects);
        if (!_held && _asked > 0) _asked--;
        var previousY = _y;
        _x += _speed * Step;
        _y += _velocityY * Step;
        _grounded = false;
        if (!Collide(objects, previousY)) return false;
        Touch(objects);
        return _y is > Lowest and < Highest;
    }

    /// <summary>What the button and gravity do to the speed.</summary>
    private void Steer(ImmutableArray<CourseObject> objects)
    {
        var weight = Gravity / _size * Step;
        if (_vehicle is Vehicle.Ship or Vehicle.Dart or Vehicle.Saucer)
        {
            Fly(weight);
            _asked = 0;
            return;
        }

        if (_grounded) Leave(objects);
        else if (_asked > 0) TakeRing(objects);
        _velocityY -= weight * _gravityDirection;
    }

    /// <summary>What flies answers wherever it is.</summary>
    private void Fly(double weight)
    {
        switch (_vehicle)
        {
            case Vehicle.Ship:
                var push = (_held ? weight : -weight) * Wings;
                var climb = _velocityY + (push * _gravityDirection);
                _velocityY = Math.Min(ShipSpeed, Math.Max(-ShipSpeed, climb));
                break;
            case Vehicle.Dart:
                _velocityY = (_held ? _speed : -_speed) * _gravityDirection;
                break;
            default:
                if (_asked > 0) _velocityY = HopSpeed * _gravityDirection;
                _velocityY -= weight * Float * _gravityDirection;
                break;
        }
    }

    /// <summary>A press on a surface leaves it. A cube jumps again as long as the button is held; the others wait for a new press.</summary>
    private void Leave(ImmutableArray<CourseObject> objects)
    {
        if (_asked == 0 && !(_held && _vehicle is Vehicle.Cube)) return;
        switch (_vehicle)
        {
            case Vehicle.Cube:
                _velocityY = JumpSpeed * _gravityDirection;
                break;
            case Vehicle.Ball:
                _gravityDirection *= -1;
                break;
            default:
                Strike(objects);
                break;
        }

        _asked = 0;
    }

    /// <summary>What can be hit of the vehicle.</summary>
    private Bounds Body
    {
        get
        {
            var share = _vehicle switch { Vehicle.Ship or Vehicle.Saucer => 0.8, Vehicle.Dart => 0.4, _ => 1 };
            var half = _size * share / 2;
            return new(_x - half, _x + half, _y - half, _y + half);
        }
    }

    /// <summary>Up at once to the closest surface over the head: its spikes hurt as usual. Nothing happens under the open sky.</summary>
    private void Strike(ImmutableArray<CourseObject> objects)
    {
        var body = Body;
        var upright = _gravityDirection > 0;
        var half = (body.Top - body.Bottom) / 2;
        var nearest = double.PositiveInfinity;
        foreach (var item in objects)
        {
            var solid = item.Type is GameObjectType.Ground or GameObjectType.Ceiling or GameObjectType.Block;
            if (!solid || item.Bounds.Left >= body.Right || item.Bounds.Right <= body.Left) continue;
            var above = upright ? item.Bounds.Bottom - body.Top : body.Bottom - item.Bounds.Top;
            if (above >= 0 && above < nearest) nearest = above;
        }

        if (double.IsPositiveInfinity(nearest)) return;
        _y = upright ? body.Top + nearest - half : body.Bottom - nearest + half;
        _velocityY = 0;
        _gravityDirection *= -1;
    }

    /// <summary>A press in the air throws the vehicle off the ring that it is on.</summary>
    private void TakeRing(ImmutableArray<CourseObject> objects)
    {
        var body = Body;
        foreach (var item in objects)
        {
            if (item.Type is not (GameObjectType.Ring or GameObjectType.GravityRing) || _used[item.Index] || !body.Meets(item.Bounds)) continue;
            if (item.Type is GameObjectType.GravityRing) _gravityDirection *= -1;
            _velocityY = item.Value * _gravityDirection;
            _asked = 0;
            _used[item.Index] = true;
            return;
        }
    }

    private bool Collide(ImmutableArray<CourseObject> objects, double previousY)
    {
        var body = Body;
        foreach (var item in objects)
        {
            if (!body.Meets(item.Bounds)) continue;
            switch (item.Type)
            {
                case GameObjectType.Spike or GameObjectType.Stalactite or GameObjectType.Saw:
                case GameObjectType.Ground or GameObjectType.Ceiling or GameObjectType.Block when !MeetBlock(body, item.Bounds, previousY):
                    return false;
            }
        }

        return true;
    }

    /// <summary>Lands on the block or bumps its head against it. False when the vehicle hits its side.</summary>
    private bool MeetBlock(in Bounds body, in Bounds block, double previousY)
    {
        var half = (body.Top - body.Bottom) / 2;
        var upright = _gravityDirection > 0;
        var flies = _vehicle is Vehicle.Ship or Vehicle.Dart;
        var overlap = Math.Min(body.Right, block.Right) - Math.Max(body.Left, block.Left);
        // How deep the feet are in the block, and how deep the head is.
        var feetDepth = upright ? block.Top - body.Bottom : body.Top - block.Bottom;
        var headDepth = upright ? body.Top - block.Bottom : block.Top - body.Bottom;
        var cameFromAbove = upright ? previousY - half >= block.Top - 0.15 : previousY + half <= block.Bottom + 0.15;
        var falling = _velocityY * _gravityDirection <= 0;

        if (cameFromAbove || feetDepth <= CornerForgiveness)
        {
            // A cube that is still climbing goes past the edge without a stop.
            if (!falling && !flies) return true;
            _y = upright ? block.Top + half : block.Bottom - half;
            _velocityY = 0;
            _grounded = true;
            return true;
        }

        if (headDepth <= CornerForgiveness || (!falling && headDepth < overlap))
        {
            // The head touches the underside: the climb stops there, the run goes on below.
            _y = upright ? block.Bottom - half : block.Top + half;
            _velocityY = 0;
            return true;
        }

        return false;
    }

    private void Touch(ImmutableArray<CourseObject> objects)
    {
        var body = Body;
        foreach (var item in objects)
        {
            if (!_used[item.Index] && body.Meets(item.Bounds)) _used[item.Index] = Act(item);
        }
    }

    /// <summary>False for the objects that do nothing when the vehicle touches them.</summary>
    private bool Act(CourseObject item)
    {
        switch (item.Type)
        {
            case GameObjectType.Pad or GameObjectType.GravityPad:
                if (item.Type is GameObjectType.GravityPad) _gravityDirection *= -1;
                _velocityY = item.Value * _gravityDirection;
                _grounded = false;
                return true;
            case GameObjectType.SpeedPortal:
                _speed = item.Value;
                return true;
            case GameObjectType.SizePortal:
                // The feet stay where they are.
                _y += (item.Value - _size) / 2 * _gravityDirection;
                _size = item.Value;
                return true;
            case GameObjectType.GravityPortal when _gravityDirection * item.Value < 0:
                _gravityDirection = item.Value;
                _velocityY /= 2;
                _grounded = false;
                return true;
            case GameObjectType.CubePortal:
                return Ride(Vehicle.Cube);
            case GameObjectType.ShipPortal:
                return Ride(Vehicle.Ship);
            case GameObjectType.BallPortal:
                return Ride(Vehicle.Ball);
            case GameObjectType.DartPortal:
                return Ride(Vehicle.Dart);
            case GameObjectType.SaucerPortal:
                return Ride(Vehicle.Saucer);
            case GameObjectType.BoltPortal:
                return Ride(Vehicle.Bolt);
            default:
                return item.Type is GameObjectType.GravityPortal;
        }
    }

    private bool Ride(Vehicle vehicle)
    {
        if (_vehicle != vehicle) _velocityY /= 2;
        _vehicle = vehicle;
        return true;
    }
}

/// <summary>Where a run ends.</summary>
/// <param name="Percentage">Share of the course, as the players read it.</param>
/// <param name="Finished">True when the vehicle crossed the finish line.</param>
/// <param name="Steps">Steps of 1/60 beat.</param>
/// <param name="X">Position of the centre of the vehicle.</param>
/// <param name="Y">Height of the centre of the vehicle.</param>
[StructLayout(LayoutKind.Auto)]
internal readonly record struct RaceResult(int Percentage, bool Finished, int Steps, double X, double Y);
