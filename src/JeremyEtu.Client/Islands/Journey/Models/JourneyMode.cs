using System.Text.Json.Serialization;
using JeremyEtu.Client.Interop;

namespace JeremyEtu.Client.Islands.Journey.Models;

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
    /// <summary>As the title screen shows them.</summary>
    public static IReadOnlyList<JourneyMode> All { get; } = [JourneyMode.Voyage, JourneyMode.Libre, JourneyMode.Zen];

    extension(JourneyMode mode)
    {
        /// <summary>Its name is the same on screen and in the code.</summary>
        public string Label => mode.ToString();

        public string Pitch => mode switch
        {
            JourneyMode.Zen => "Sans score ni chute. Juste le vent.",
            JourneyMode.Voyage => "L’histoire d’Ysé, de l’aube à l’aube retrouvée.",
            _ => "Le plus loin possible, devant la tempête."
        };
    }
}
