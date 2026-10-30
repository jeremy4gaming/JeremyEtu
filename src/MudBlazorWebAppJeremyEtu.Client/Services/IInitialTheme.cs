namespace MudBlazorWebAppJeremyEtu.Client.Services;

/// <summary>Theme chosen by the visitor ("light" or "dark"), known on the server during prerendering.</summary>
public interface IInitialTheme
{
    string? GetTheme();
}
