using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.JSInterop;

namespace MudBlazorWebAppJeremyEtu.Client.Interop;

internal static class ScriptCalls
{
    /// <summary>What JSON needs to keep of a type read from a script once the client is trimmed.</summary>
    public const DynamicallyAccessedMemberTypes JsonMembers = DynamicallyAccessedMemberTypes.PublicConstructors
        | DynamicallyAccessedMemberTypes.PublicFields | DynamicallyAccessedMemberTypes.PublicProperties;

    /// <summary>
    /// Everything a script call can throw for a reason outside the page: script error, circuit closed or not
    /// connected yet, no answer in time, unexpected answer.
    /// </summary>
    public static bool IsFailure(Exception exception) => exception is JSException or JSDisconnectedException or OperationCanceledException
        or JsonException or InvalidOperationException or NotSupportedException;

    extension(IJSRuntime js)
    {
        /// <summary>Calls an optional helper of <c>dist/app.js</c>: the page works the same without its answer.</summary>
        public async Task<T?> TryReadAsync<[DynamicallyAccessedMembers(JsonMembers)] T>(string function)
        {
            try
            {
                return await js.InvokeAsync<T>(function).ConfigureAwait(false);
            }
            catch (Exception exception) when (IsFailure(exception))
            {
                return default;
            }
        }

        /// <inheritdoc cref="TryReadAsync{T}"/>
        public async Task TryRunAsync(string function, params object?[] args)
        {
            try
            {
                await js.InvokeVoidAsync(function, args).ConfigureAwait(false);
            }
            catch (Exception exception) when (IsFailure(exception))
            {
                // Optional: storage blocked, script not loaded or page already closed.
            }
        }
    }
}
