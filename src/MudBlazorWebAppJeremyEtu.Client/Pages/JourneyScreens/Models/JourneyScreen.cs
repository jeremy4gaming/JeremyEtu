namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>Menu screens. Loading, error and play are derived from the state of the page.</summary>
public enum JourneyScreen
{
    Title,
    Modes,
    Missions,
    Collection,
    Results,
    Premise,
    Ending
}

/// <summary>What stands between the player and the next run.</summary>
public enum LaunchState
{
    /// <summary>The landscape is loading.</summary>
    Loading,

    /// <summary>A run can start.</summary>
    Ready,

    /// <summary>A run was asked for and the engine is preparing it.</summary>
    Starting
}

public enum CollectionTab
{
    Items,
    Achievements,
    Records
}
