using System.Text.Json;
using System.Text.Json.Serialization;

namespace JeremyEtu.Client.Islands.Draw;

/// <summary>What the page shows around the sheet, sent by <c>draw/workshop.ts</c> at each change.</summary>
public sealed record DrawState
{
    public IReadOnlyList<DrawSide> Sides { get; init; } = [];

    public IReadOnlyList<DrawCorner> Corners { get; init; } = [];

    /// <summary>Number of points.</summary>
    public int Points { get; init; }

    public bool Closed { get; init; }

    /// <summary>Total length of the sides, in millimetres.</summary>
    public double Length { get; init; }

    /// <summary>In square millimetres; 0 for an open part.</summary>
    public double Area { get; init; }

    /// <summary>Name of the point that would be deleted: the selected one, or the last one.</summary>
    public string? Removable { get; init; }

    public bool CanClose { get; init; }

    public bool CanUndo { get; init; }

    public bool CanRedo { get; init; }

    /// <summary>Grid step in millimetres; 0 places the points freely.</summary>
    public int Step { get; init; } = 5;

    /// <summary>Moving a point of an open part brings the rest along, without changing its lengths and angles.</summary>
    public bool KeepShape { get; init; } = true;
}

public sealed record DrawSide(int Index, string Name, double Length, bool Editable);

public sealed record DrawCorner(int Index, string Name, double Degrees, bool Editable);

[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, GenerationMode = JsonSourceGenerationMode.Metadata)]
[JsonSerializable(typeof(DrawState))]
internal sealed partial class DrawJsonContext : JsonSerializerContext;
