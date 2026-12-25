using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;
using Microsoft.JSInterop.Infrastructure;

namespace JeremyEtu.Tests;

/// <summary>
/// Stands in for <c>dist/journey.js</c>. Replies and arguments go through JSON with the options of the real interop. A function
/// without a reply answers nothing, like most of those of the engine.
/// </summary>
internal sealed class JourneyEngineFake
{
    private static readonly JsonSerializerOptions Interop = new()
    {
        MaxDepth = 32,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly Dictionary<string, Func<string>> _replies = [with(StringComparer.Ordinal)];
    private readonly Dictionary<string, TaskCompletionSource> _held = [with(StringComparer.Ordinal)];

    public JourneyEngineFake() => Runtime = new ScriptRuntime(this);

    public IJSRuntime Runtime { get; }

    public List<string> Calls { get; } = [];

    public string? FocusedElement { get; private set; }

    /// <summary>The scene element handed to <c>initialize</c>.</summary>
    public string? Stage { get; private set; }

    public bool Disposed { get; private set; }

    public void Reply(string identifier, object? value)
    {
        var json = JourneyMessages.Write(value);
        _replies[identifier] = () => json;
    }

    public void Fail(string identifier, Exception exception) => _replies[identifier] = () => throw exception;

    /// <summary>The next call waits until the returned source is completed. The page then goes on before <c>SetResult</c> returns.</summary>
    public TaskCompletionSource Hold(string identifier) => _held[identifier] = new();

    public string[] CallsTo(string identifier) =>
        [.. Calls.Where(call => call.StartsWith(identifier + "(", StringComparison.Ordinal))];

    private async ValueTask<TValue> RunAsync<TValue>(string identifier, object?[]? args)
    {
        if (identifier.EndsWith("domWrapper.focus", StringComparison.Ordinal))
        {
            FocusedElement = ((ElementReference)args![0]!).Id;
            return default!;
        }

        if (identifier == "initialize") Stage = ((ElementReference)args![0]!).Id;
        if (identifier != "import")
            Calls.Add($"{identifier}({(identifier == "initialize" ? "" : string.Join(",", (args ?? []).Select(arg => JsonSerializer.Serialize(arg, Interop))))})");
        if (_held.Remove(identifier, out var held)) await held.Task.ConfigureAwait(false);
        if (identifier == "import") return (TValue)Runtime;
        if (!_replies.TryGetValue(identifier, out var reply)) return default!;
        var json = reply();
        return typeof(TValue) == typeof(IJSVoidResult) ? default! : JsonSerializer.Deserialize<TValue>(json, Interop)!;
    }

    private sealed class ScriptRuntime(JourneyEngineFake owner) : IJSRuntime, IJSObjectReference
    {
        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, object?[]? args) => owner.RunAsync<TValue>(identifier, args);

        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, CancellationToken cancellationToken, object?[]? args) =>
            owner.RunAsync<TValue>(identifier, args);

        public ValueTask DisposeAsync()
        {
            owner.Disposed = true;
            return default;
        }
    }
}
