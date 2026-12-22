namespace MudBlazorWebAppJeremyEtu.Client.Services;

internal static class Html
{
    /// <summary>
    /// ARIA states need the words « true » and « false ». Blazor renders a boolean as a bare attribute, or not
    /// at all, and screen readers ignore both.
    /// </summary>
    public static string Aria(bool value) => value ? "true" : "false";
}
