using System.Text.RegularExpressions;

namespace MudBlazorWebAppJeremyEtu.Domain;

public static partial class GameId
{
    public static bool IsValid(string? id) =>
        id is { Length: > 0 and <= 64 } && IdPattern().IsMatch(id);

    [GeneratedRegex(@"^[a-zA-Z0-9_-]+\z", RegexOptions.CultureInvariant)]
    private static partial Regex IdPattern();
}
