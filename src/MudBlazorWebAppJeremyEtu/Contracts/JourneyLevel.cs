using System.Text.RegularExpressions;

namespace MudBlazorWebAppJeremyEtu.Contracts;

public sealed record JourneyPoint(double X, double Y);
public sealed record JourneyPickup(double X, double Y);

public sealed record JourneyLevel(
    string Id, string Name, string Subtitle, string Biome,
    string SkyTop, string SkyBottom, string DistantColor, string MidColor,
    string GroundColor, string AccentColor, int Difficulty, double Length,
    IReadOnlyList<JourneyPoint> Terrain, IReadOnlyList<JourneyPickup> Pickups);

/// <summary>
/// Schema rules for Journey level files. Mirrored by the client test
/// <c>tests/journey/journey-levels.test.ts</c>; keep both in sync.
/// </summary>
internal static partial class JourneyLevelSchema
{
    public const int MaxIdLength = 64;

    /// <summary>Lower-case slug: <c>word(-word)*</c>, at most 64 characters.</summary>
    public static bool IsValidId(string? id)
        => id is { Length: > 0 and <= MaxIdLength } && IdPattern().IsMatch(id);

    /// <summary>
    /// Returns every schema violation of <paramref name="level"/> read from
    /// <c>{fileId}.json</c>. An empty list means the level is valid.
    /// Deserialized records can contain nulls despite the non-nullable annotations,
    /// so every reference is checked.
    /// </summary>
    public static IReadOnlyList<string> Validate(JourneyLevel? level, string fileId)
    {
        var errors = new List<string>();
        if (level is null)
        {
            errors.Add("document is empty or null");
            return errors;
        }

        if (!IsValidId(level.Id))
        {
            errors.Add($"id '{level.Id}' is not a lower-case slug of at most {MaxIdLength} characters");
        }
        else if (!string.Equals(level.Id, fileId, StringComparison.Ordinal))
        {
            errors.Add($"id '{level.Id}' does not match file name '{fileId}.json'");
        }

        if (string.IsNullOrWhiteSpace(level.Name)) errors.Add("name is required");
        if (string.IsNullOrWhiteSpace(level.Biome)) errors.Add("biome is required");

        CheckColor(errors, "skyTop", level.SkyTop);
        CheckColor(errors, "skyBottom", level.SkyBottom);
        CheckColor(errors, "distantColor", level.DistantColor);
        CheckColor(errors, "midColor", level.MidColor);
        CheckColor(errors, "groundColor", level.GroundColor);
        CheckColor(errors, "accentColor", level.AccentColor);

        if (level.Difficulty < 1) errors.Add($"difficulty must be an integer >= 1 (got {level.Difficulty})");

        var lengthValid = double.IsFinite(level.Length) && level.Length > 0;
        if (!lengthValid) errors.Add($"length must be a finite number > 0 (got {level.Length})");

        if (level.Terrain is null || level.Terrain.Count < 2)
        {
            errors.Add("terrain requires at least 2 points");
        }
        else
        {
            for (var i = 0; i < level.Terrain.Count; i++)
            {
                var point = level.Terrain[i];
                if (point is null || !double.IsFinite(point.X) || !double.IsFinite(point.Y))
                {
                    errors.Add($"terrain[{i}] must have finite x and y");
                    continue;
                }

                var previous = i > 0 ? level.Terrain[i - 1] : null;
                if (previous is not null && double.IsFinite(previous.X) && point.X <= previous.X)
                {
                    errors.Add($"terrain[{i}].x ({point.X}) must be strictly greater than terrain[{i - 1}].x ({previous.X})");
                }
            }
        }

        if (level.Pickups is null)
        {
            errors.Add("pickups array is required (may be empty)");
        }
        else
        {
            for (var i = 0; i < level.Pickups.Count; i++)
            {
                var pickup = level.Pickups[i];
                if (pickup is null || !double.IsFinite(pickup.X) || !double.IsFinite(pickup.Y))
                {
                    errors.Add($"pickups[{i}] must have finite x and y");
                }
                else if (lengthValid && (pickup.X < 0 || pickup.X > level.Length))
                {
                    errors.Add($"pickups[{i}].x ({pickup.X}) must be within [0, {level.Length}]");
                }
            }
        }

        return errors;
    }

    private static void CheckColor(List<string> errors, string field, string? value)
    {
        if (value is null || !ColorPattern().IsMatch(value))
        {
            errors.Add($"{field} must be a #rrggbb colour (got '{value}')");
        }
    }

    [GeneratedRegex(@"^[a-z0-9]+(?:-[a-z0-9]+)*\z", RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 100)]
    private static partial Regex IdPattern();

    [GeneratedRegex(@"^#[0-9a-fA-F]{6}\z", RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 100)]
    private static partial Regex ColorPattern();
}
