using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Theme;

internal sealed class CookieInitialTheme(IHttpContextAccessor accessor) : IInitialTheme
{
    public const string CookieName = "jl-theme";

    public string? GetTheme()
    {
        var value = accessor.HttpContext?.Request.Cookies[CookieName];
        return value is "light" or "dark" ? value : null;
    }
}
