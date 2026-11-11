using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    // ------------------------------------------------------------------ meta
    private async Task RefreshMeta()
    {
        var snapshot = await TryCall<JsonElement>("getMeta");
        var parsed = MetaView.Parse(snapshot);
        if (parsed is not null) _meta = parsed;
    }

    private async Task LoadCollection()
    {
        _collectionLoading = true;
        await InvokeAsync(StateHasChanged);
        var data = await TryCall<JsonElement>("getCollection");
        var parsed = CollectionData.Parse(data);
        if (parsed is not null && (parsed.Cosmetics.Count > 0 || parsed.Achievements.Count > 0)) _collection = parsed;
        _collectionLoading = false;
        if (!_disposed) await InvokeAsync(StateHasChanged);
    }

    private async Task SwapMission(string id)
    {
        if (_metaBusy || Running) return;
        _metaBusy = true;
        try
        {
            await TryCallVoid("swapMission", id);
            await RefreshMeta();
        }
        finally { _metaBusy = false; }
    }

    private async Task Equip(CosmeticItem item)
    {
        if (_metaBusy || item.Equipped || !item.Owned) return;
        _metaBusy = true;
        try
        {
            await TryCallVoid("equipCosmetic", item.Slot, item.Id);
            await LoadCollection();
            await RefreshMeta();
        }
        finally { _metaBusy = false; }
    }

    private async Task AfterRunAsync()
    {
        await RefreshMeta();
        if (_runMode == "voyage") _chapterId = _report?.NextChapter ?? ResumeChapterId ?? _chapterId;
        if (_report is { } report && (report.Unlocks.Count > 0 || report.Achievements.Count > 0)) await LoadCollection();
        if (!_disposed) await InvokeAsync(StateHasChanged);
    }

    private async Task<T?> TryCall<[DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors | DynamicallyAccessedMemberTypes.PublicFields | DynamicallyAccessedMemberTypes.PublicProperties)] T>(string identifier, params object?[] args)
    {
        if (_module is null || _disposed) return default;
        try { return await _module.InvokeAsync<T>(identifier, args); }
        catch (JSDisconnectedException) { return default; }
        catch (Exception exception) when (exception is JSException or JsonException or InvalidOperationException or NotSupportedException)
        {
            await Console.Error.WriteLineAsync($"Journey: {identifier} unavailable ({ErrorText.FirstLine(exception.Message)})");
            return default;
        }
    }

    private async Task<bool> TryCallVoid(string identifier, params object?[] args)
    {
        if (_module is null || _disposed) return false;
        try { await _module.InvokeVoidAsync(identifier, args); return true; }
        catch (JSDisconnectedException) { return false; }
        catch (JSException exception)
        {
            await Console.Error.WriteLineAsync($"Journey: {identifier} unavailable ({ErrorText.FirstLine(exception.Message)})");
            return false;
        }
    }

}
