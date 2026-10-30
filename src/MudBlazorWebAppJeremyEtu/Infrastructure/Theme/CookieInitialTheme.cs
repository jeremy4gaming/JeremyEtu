using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Theme;

public sealed class CookieInitialTheme(IHttpContextAccessor accessor) : IInitialTheme
{
    public const string CookieName = "jl-theme";

    public string? Get()
    {
        var value = accessor.HttpContext?.Request.Cookies[CookieName];
        return value is "light" or "dark" ? value : null;
    }
}
