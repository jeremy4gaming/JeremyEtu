using System.Globalization;
using System.Text;

namespace JeremyEtu.Contracts;

/// <summary>The name a player shows to the others, in a race or on a leaderboard.</summary>
internal static class PlayerName
{
    public const int MaxLength = 32;
    private const string Default = "Invité";

    /// <summary>Removes the invisible characters, which would allow a blank name or a perfect copy of another one.</summary>
    public static string Normalize(string? name)
    {
        var visible = new StringBuilder(MaxLength);
        foreach (var rune in (name ?? "").Normalize(NormalizationForm.FormC).EnumerateRunes())
        {
            var space = Rune.IsWhiteSpace(rune);
            if (space ? visible.Length == 0 || visible[^1] == ' ' : IsInvisible(rune)) continue;
            if (visible.Length + rune.Utf16SequenceLength > MaxLength) break;
            visible.Append(space ? " " : rune.ToString());
        }

        var result = visible.ToString().TrimEnd();
        return result.Length == 0 ? Default : result;
    }

    private static bool IsInvisible(Rune rune) => Rune.GetUnicodeCategory(rune) is
        UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.PrivateUse or UnicodeCategory.OtherNotAssigned;
}
