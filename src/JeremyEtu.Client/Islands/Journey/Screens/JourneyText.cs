using JeremyEtu.Client.Components;
using JeremyEtu.Client.Islands.Journey.Models;

namespace JeremyEtu.Client.Islands.Journey.Screens;

internal static class JourneyText
{
    public static string Format(long value) => value.ToString("N0", FrenchNumbers.Format);

    public static string FormatTime(double seconds)
    {
        var total = (int)Math.Round(seconds);
        return $"{total / 60}:{total % 60:00}";
    }

    /// <summary>Plural ending: nothing for 0 and 1.</summary>
    public static string Plural(int count, string ending = "s") => count > 1 ? ending : "";

    /// <summary>The best of Libre in the chosen landscape, on one line.</summary>
    public static string Describe(LevelRecord record) =>
        $"Record ici : {Format(record.Score)} pts · {Format(record.Distance)} m{(record.Medal is { } medal ? $" · {medal.Name}" : "")}";
}
