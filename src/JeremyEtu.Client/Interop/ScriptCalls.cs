using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.JSInterop;

namespace JeremyEtu.Client.Interop;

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
}
