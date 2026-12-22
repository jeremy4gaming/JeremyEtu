using MudBlazor;

namespace MudBlazorWebAppJeremyEtu.Client.Layout;

/// <summary>Colours and sizes given to MudBlazor; the rest of the design is in <c>css/App.css</c>.</summary>
internal static class SiteTheme
{
    public static MudTheme Current { get; } = new()
    {
        PaletteLight = new PaletteLight
        {
            Primary = "#d93a3f",
            Secondary = "#0b6e99",
            Black = "#121316",
            White = "#ffffff",
            AppbarText = "#121316",
            AppbarBackground = "#f6f6f7",
            DrawerBackground = "#ffffff",
            Background = "#f6f6f7",
            Surface = "#ffffff",
            TextPrimary = "#121316",
            TextSecondary = "#5c5f68",
            GrayLight = "#a3a5ad",
            GrayLighter = "#c7c9ce",
            ActionDefault = "#121316",
            ActionDisabled = "#8b8d96",
            ActionDisabledBackground = "#e7e7ea",
            Divider = "#00000014",
            LinesDefault = "#00000016",
            LinesInputs = "#00000026",
            TableLines = "#00000014",
            OverlayLight = "#ffffffaa",
            Info = "#0b6e99",
            Success = "#157f3c",
            Warning = "#8a5a00",
            Error = "#c22f35",
        },
        PaletteDark = new PaletteDark
        {
            Primary = "#ff6363",
            Secondary = "#59c2ff",
            Black = "#07080a",
            White = "#ffffff",
            AppbarText = "#f4f5f7",
            AppbarBackground = "#07080a",
            DrawerBackground = "#0a0b0d",
            Background = "#07080a",
            Surface = "#101114",
            TextPrimary = "#f4f5f7",
            TextSecondary = "#a2a4ab",
            GrayLight = "#8b8d96",
            GrayLighter = "#b9bbc2",
            ActionDefault = "#d6d7db",
            ActionDisabled = "#6b6d75",
            ActionDisabledBackground = "#1a1c20",
            Divider = "#ffffff17",
            LinesDefault = "#ffffff1a",
            LinesInputs = "#ffffff2b",
            TableLines = "#ffffff1a",
            OverlayLight = "#ffffff14",
            Info = "#59c2ff",
            Success = "#6fd68a",
            Warning = "#f5c451",
            Error = "#ff6363",
        },
        LayoutProperties = new LayoutProperties
        {
            DefaultBorderRadius = "12px",
            AppbarHeight = "4.25rem",
            DrawerWidthLeft = "17rem",
        },
    };
}
