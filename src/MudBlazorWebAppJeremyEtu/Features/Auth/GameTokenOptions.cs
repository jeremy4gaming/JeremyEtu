using System.Text;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

internal sealed class GameTokenOptions
{
    public const string SectionName = "GameToken";

    public string Issuer { get; set; } = "MudBlazorWebAppJeremyEtu";
    public string Audience { get; set; } = "MudBlazorWebAppJeremyEtu";
    public string SigningKey { get; set; } = string.Empty;
    public int TokenMinutes { get; set; } = 240;

    public bool HasValidSigningKey(bool isDevelopment) =>
        !string.IsNullOrWhiteSpace(SigningKey) && Encoding.UTF8.GetByteCount(SigningKey) >= 32 &&
        (isDevelopment || (!SigningKey.StartsWith("development-", StringComparison.OrdinalIgnoreCase) &&
                           !SigningKey.StartsWith("replace-", StringComparison.OrdinalIgnoreCase)));
}
