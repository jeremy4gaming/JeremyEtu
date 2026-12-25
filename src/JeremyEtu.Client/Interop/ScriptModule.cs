using System.Diagnostics.CodeAnalysis;
using Microsoft.JSInterop;
using Microsoft.JSInterop.Infrastructure;

namespace JeremyEtu.Client.Interop;

internal enum ScriptStatus
{
    Ok,
    Failed,

    /// <summary>The page or its circuit is gone, or the module is not loaded yet: there is nothing to update.</summary>
    Closed
}

/// <summary>Outcome of a script call: a failure is a value to handle, never an exception.</summary>
internal readonly record struct ScriptResult<T>(ScriptStatus Status, T? Value = default, string Error = "")
{
    public bool Ok => Status == ScriptStatus.Ok;

    public bool Failed => Status == ScriptStatus.Failed;
}

/// <summary>
/// One of the bundles of <c>wwwroot/dist</c>, tied to the page that uses it. The first visit runs on a server
/// circuit (InteractiveAuto), which can drop or time out during any call: every failure is caught here.
/// </summary>
/// <param name="js">Runtime of the page.</param>
/// <param name="logger">Of the page: what fails goes to the console, or to the log of the server on a circuit.</param>
/// <param name="path">Bundle to import.</param>
/// <param name="startFunction">Export that starts the bundle.</param>
/// <param name="stopFunction">Export called when the page goes, if it had started the bundle.</param>
internal sealed partial class ScriptModule(IJSRuntime js, ILogger logger, string path, string startFunction, string stopFunction) : IAsyncDisposable
{
    private IJSObjectReference? _module;
    private bool _started;
    private bool _closed;

    /// <summary>Downloads the bundle, once. Every other call is ignored until then.</summary>
    public async Task<ScriptResult<bool>> LoadAsync()
    {
        if (_closed) return new(ScriptStatus.Closed);
        if (_module is not null) return new(ScriptStatus.Ok, true);
        try
        {
            _module = await js.InvokeAsync<IJSObjectReference>("import", path).ConfigureAwait(false);
        }
        catch (Exception exception) when (ScriptCalls.IsFailure(exception))
        {
            // The browser only names the file that it could not have.
            return Fail<bool>("import", exception) with { Error = "vérifie ta connexion." };
        }
        if (!_closed) return new(ScriptStatus.Ok, true);
        // The page was left during the download.
        await ReleaseAsync().ConfigureAwait(false);
        return new(ScriptStatus.Closed);
    }

    /// <summary>A command whose failure changes nothing on the page; it is only logged.</summary>
    public Task SendAsync(string function, params object?[] args) => RunAsync(function, args);

    public Task<ScriptResult<IJSVoidResult>> RunAsync(string function, params object?[] args) => CallAsync<IJSVoidResult>(function, args);

    public async Task<ScriptResult<T>> CallAsync<[DynamicallyAccessedMembers(ScriptCalls.JsonMembers)] T>(string function, params object?[] args)
    {
        if (_module is null || _closed) return new(ScriptStatus.Closed);
        _started |= function == startFunction;
        try
        {
            var value = await _module.InvokeAsync<T>(function, args).ConfigureAwait(false);
            return _closed ? new(ScriptStatus.Closed) : new(ScriptStatus.Ok, value);
        }
        catch (Exception exception) when (ScriptCalls.IsFailure(exception))
        {
            return Fail<T>(function, exception);
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_closed) return;
        // The browser keeps one instance of the bundle for every visit: only a visit that started it may stop it.
        if (_started) await RunAsync(stopFunction).ConfigureAwait(false);
        _closed = true;
        await ReleaseAsync().ConfigureAwait(false);
    }

    private async Task ReleaseAsync()
    {
        try
        {
            if (_module is not null) await _module.DisposeAsync().ConfigureAwait(false);
        }
        catch (Exception exception) when (ScriptCalls.IsFailure(exception))
        {
            // The browser already released the module with its page.
        }
    }

    private ScriptResult<T> Fail<T>(string function, Exception exception)
    {
        if (_closed || exception is JSDisconnectedException) return new(ScriptStatus.Closed);
        // The first line is the message of the script, the others are its stack.
        var error = exception is OperationCanceledException ? "le moteur ne répond pas." : exception.Message.Split('\n', 2)[0];
        LogFailure(path, function, error);
        return new(ScriptStatus.Failed, Error: error);
    }

    // The page says what it can do without: it is not an error. What goes to the standard error output would show the
    // banner that asks to reload the page.
    [LoggerMessage(Level = LogLevel.Warning, Message = "{Path}: {Function} failed ({Error})")]
    private partial void LogFailure(string path, string function, string error);
}
