using System.Text.RegularExpressions;

namespace MudBlazorWebAppJeremyEtu.Contracts;

public static partial class GameInputValidation
{
    public static bool IsValidId(string? id) =>
        id is { Length: > 0 and <= 64 } && IdPattern().IsMatch(id);

    public static bool IsValidAuthRequest(AuthRequestDto request, bool registering) =>
        !string.IsNullOrWhiteSpace(request.UserName) && request.UserName.Length <= 32 &&
        request.Password is { Length: > 0 and <= 256 } && (!registering || request.Password.Length >= 8);

    [GeneratedRegex(@"^[a-zA-Z0-9_-]+\z", RegexOptions.CultureInvariant)]
    private static partial Regex IdPattern();
}
