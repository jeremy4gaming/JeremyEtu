namespace MudBlazorWebAppJeremyEtu.Client.Services;

/// <summary>Theme chosen by the visitor ("light" or "dark"), known on the server during prerendering.</summary>
internal interface IInitialTheme
{
    string? GetTheme();
}
