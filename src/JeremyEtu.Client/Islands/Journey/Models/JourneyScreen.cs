namespace JeremyEtu.Client.Islands.Journey.Models;

/// <summary>What is on screen out of a run. The camera of the menus follows it (<c>runtime/camera/menu.ts</c>).</summary>
public enum JourneyScreen
{
    Title,

    /// <summary>The prologue, before the first chapter.</summary>
    Premise,
    Results,

    /// <summary>The end of the Voyage.</summary>
    Ending
}
