namespace JeremyEtu.Components;

/// <summary>Theme chosen with the button of the header. The cookie is written by <c>Scripts/site/theme.ts</c>.</summary>
internal static class SiteTheme
{
    public const string CookieName = "jl-theme";

    /// <summary>"light", "dark", or null when the page follows the system.</summary>
    public static string? ChosenIn(HttpContext context) =>
        context.Request.Cookies[CookieName] is "light" or "dark" ? context.Request.Cookies[CookieName] : null;

    /// <summary>Colour of the bars of the browser: the paper of the page (<c>Styles/site.css</c>).</summary>
    public static string PaperColor(string theme) => theme == "light" ? "#f1f5f9" : "#0b1220";
}
