using Microsoft.AspNetCore.Components;

namespace MudBlazorWebAppJeremyEtu.Client.Interop;

internal static class FocusExtensions
{
    /// <summary>Moves the focus when the element is still there; a missed focus never breaks the page.</summary>
    public static async Task TryFocusAsync(this ElementReference element)
    {
        try
        {
            await element.FocusAsync().ConfigureAwait(false);
        }
        catch (Exception exception) when (ScriptCalls.IsFailure(exception))
        {
            // The element was removed, or the page closed, before the call reached the browser.
        }
    }
}
