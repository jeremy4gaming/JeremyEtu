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

    private TaskCompletionSource? _import;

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

    /// <summary>Keeps the module downloading until the returned source is completed.</summary>
    public TaskCompletionSource HoldImport() => _import = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public string[] CallsTo(string identifier) =>
        [.. Calls.Where(call => call.StartsWith(identifier + "(", StringComparison.Ordinal))];

    private ValueTask<TValue> Run<TValue>(string identifier, object?[]? args)
    {
        if (identifier == "import") return _import is null ? ValueTask.FromResult((TValue)Runtime) : ImportAsync<TValue>(_import.Task);
        if (identifier.EndsWith("domWrapper.focus", StringComparison.Ordinal))
        {
            FocusedElement = ((ElementReference)args![0]!).Id;
            return default;
        }

        if (identifier == "initialize") Stage = ((ElementReference)args![0]!).Id;
        Calls.Add($"{identifier}({(identifier == "initialize" ? "" : string.Join(",", (args ?? []).Select(arg => JsonSerializer.Serialize(arg, Interop))))})");
        if (!_replies.TryGetValue(identifier, out var reply)) return default;
        var json = reply();
        return typeof(TValue) == typeof(IJSVoidResult) ? default : ValueTask.FromResult(JsonSerializer.Deserialize<TValue>(json, Interop)!);
    }

    private async ValueTask<TValue> ImportAsync<TValue>(Task download)
    {
        await download.ConfigureAwait(false);
        return (TValue)Runtime;
    }

    private sealed class ScriptRuntime(JourneyEngineFake owner) : IJSRuntime, IJSObjectReference
    {
        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, object?[]? args) => owner.Run<TValue>(identifier, args);

        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, CancellationToken cancellationToken, object?[]? args) =>
            owner.Run<TValue>(identifier, args);

        public ValueTask DisposeAsync()
        {
            owner.Disposed = true;
            return default;
        }
    }
}
