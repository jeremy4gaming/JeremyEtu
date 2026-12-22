using System.Text.Json.Serialization;
using MudBlazorWebAppJeremyEtu.Client.Interop;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

[JsonConverter(typeof(WireEnumConverter<JourneyMode>))]
public enum JourneyMode
{
    /// <summary>Endless run with score, combos and challenges.</summary>
    Libre,

    /// <summary>No score, no fall.</summary>
    Zen,

    /// <summary>The story, chapter after chapter.</summary>
    Voyage
}

internal static class JourneyModes
{
    extension(JourneyMode mode)
    {
        public string Label => mode switch
        {
            JourneyMode.Zen => "Zen",
            JourneyMode.Voyage => "Voyage",
            _ => "Libre"
        };

        public string Icon => mode switch
        {
            JourneyMode.Zen => "wind",
            JourneyMode.Voyage => "book",
            _ => "horizon"
        };

        public string Pitch => mode switch
        {
            JourneyMode.Zen => "Sans score ni chute. Juste le vent.",
            JourneyMode.Voyage => "Un récit en cinq chapitres, de l'aube à l'aube retrouvée.",
            _ => "Course sans fin : score, combos et défis de course."
        };
    }
}
