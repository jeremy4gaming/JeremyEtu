using MudBlazorWebAppJeremyEtu.Domain;

namespace MudBlazorWebAppJeremyEtu.Contracts;

public static class GameInputValidation
{
    public static bool IsValidId(string? id) => GameId.IsValid(id);

    public static bool IsValidAuthRequest(AuthRequestDto request, bool registering) =>
        !string.IsNullOrWhiteSpace(request.UserName) && request.UserName.Length <= 32 &&
        request.Password is { Length: > 0 and <= 256 } && (!registering || request.Password.Length >= 8);
}
