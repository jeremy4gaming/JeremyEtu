using System.Globalization;

namespace JeremyEtu.Client.Components;

internal static class FrenchNumbers
{
    /// <summary>
    /// Written here rather than taken from the « fr-FR » culture: the browser would download 150 KB of language data for
    /// these two signs (InvariantGlobalization in the project file).
    /// </summary>
    public static NumberFormatInfo Format { get; } = NumberFormatInfo.ReadOnly(new()
    {
        NumberDecimalSeparator = ",",
        NumberGroupSeparator = "\u202F"
    });
}
