using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using MudBlazorWebAppJeremyEtu.Client.Interop;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

/// <summary>
/// A text revealed step by step (CSS only). Any input shows it at once, then the focus moves to the main
/// action, on key <em>up</em> because Space activates a button when it is released.
/// </summary>
public abstract class StoryScreen : ComponentBase
{
    private bool _focusMoved;

    protected bool Skipped { get; private set; }

    /// <summary>Focused when the screen opens.</summary>
    protected ElementReference Opening { get; set; }

    protected ElementReference PrimaryAction { get; set; }

    protected override Task OnAfterRenderAsync(bool firstRender) => firstRender ? Opening.TryFocusAsync() : Task.CompletedTask;

    protected void Skip() => Skipped = true;

    private protected void OnKeyDown(KeyboardEventArgs args)
    {
        if (!IsNavigation(args)) Skip();
    }

    private protected Task OnKeyUpAsync(KeyboardEventArgs args)
    {
        if (!Skipped || _focusMoved || IsNavigation(args)) return Task.CompletedTask;
        _focusMoved = true;
        return PrimaryAction.TryFocusAsync();
    }

    private static bool IsNavigation(KeyboardEventArgs args) => args.Key is "Tab" or "Shift" or "Escape";
}
