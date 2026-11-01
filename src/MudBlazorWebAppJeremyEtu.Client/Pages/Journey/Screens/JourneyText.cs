using System.Globalization;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

internal static class JourneyText
{
    private static readonly CultureInfo French = CultureInfo.GetCultureInfo("fr-FR");

    public static string Format(int value) => value.ToString("N0", French);

    public static string Format(long value) => value.ToString("N0", French);

    public static string FormatTime(double seconds)
    {
        var total = (int)Math.Round(seconds);
        return $"{total / 60}:{total % 60:00}";
    }

    public static string Icon(string name) => $"#hz-i-{name}";
}
