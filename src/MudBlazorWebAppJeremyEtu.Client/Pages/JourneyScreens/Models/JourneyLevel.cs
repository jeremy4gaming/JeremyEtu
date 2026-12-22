namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

public sealed record JourneyLevel
{
    public string Id { get; init; } = "";

    public string Name { get; init; } = "";

    public string Subtitle { get; init; } = "";

    public int Difficulty { get; init; }

    public string AccentColor { get; init; } = "#ffe1a0";
}
