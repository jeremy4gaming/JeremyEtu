using System.Text.RegularExpressions;

namespace MudBlazorWebAppJeremyEtu.Contracts;

internal static partial class GameId
{
    public const int MaxLength = 64;
    public const string Pattern = @"^[a-zA-Z0-9_-]+\z";

    public static bool IsValid(string? id) =>
        id is { Length: > 0 and <= MaxLength } && IdPattern().IsMatch(id);

    [GeneratedRegex(Pattern, RegexOptions.CultureInvariant, matchTimeoutMilliseconds: 100)]
    private static partial Regex IdPattern();
}
