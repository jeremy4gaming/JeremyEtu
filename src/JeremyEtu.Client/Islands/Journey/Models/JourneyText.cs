using JeremyEtu.Client.Components;

namespace JeremyEtu.Client.Islands.Journey.Models;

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
}
