using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    // ------------------------------------------------------------------ lifecycle
    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (firstRender)
        {
            await InitializeAsync();
            return;
        }
        try
        {
            if (_paused && Running && !_pauseFocused)
            {
                _pauseFocused = true;
                await _resumeButton.FocusAsync();
            }
            else if (!_paused && _pauseFocused)
            {
                _pauseFocused = false;
                // Focus returns to the scene, not to the pause button: a focused
                // button would swallow Space (ISS-010) and Space would re-pause.
                if (Running) await _stage.FocusAsync();
            }
            if (_loadError is not null && !_errorFocused)
            {
                _errorFocused = true;
                await _retryButton.FocusAsync();
            }
            else if (_loadError is null) _errorFocused = false;
            if (_focus != FocusTarget.None && _loadError is null && _levels.Count > 0)
            {
                var target = _focus;
                _focus = FocusTarget.None;
                // Headings (tabindex -1) rather than the first button: Space then
                // starts the title hold instead of activating a control.
                switch (target)
                {
                    case FocusTarget.Title: await (_titleScreen?.Heading ?? default).FocusAsync(); break;
                    case FocusTarget.Modes: await (_modesHead?.Heading ?? default).FocusAsync(); break;
                    case FocusTarget.ModeLibre: await _modeRefs["libre"].FocusAsync(); break;
                    case FocusTarget.ModeZen: await _modeRefs["zen"].FocusAsync(); break;
                    case FocusTarget.ModeVoyage: await _modeRefs["voyage"].FocusAsync(); break;
                    case FocusTarget.Premise: await _premiseHeading.FocusAsync(); break;
                    case FocusTarget.PremisePrimary: await _premisePrimary.FocusAsync(); break;
                    case FocusTarget.Ending: await _endingRegion.FocusAsync(); break;
                    case FocusTarget.EndingPrimary: await _endingPrimary.FocusAsync(); break;
                    case FocusTarget.Missions: await (_missionsScreen?.Heading ?? default).FocusAsync(); break;
                    case FocusTarget.Collection: await (_collectionScreen?.Heading ?? default).FocusAsync(); break;
                    case FocusTarget.Tab: await (_collectionScreen is null ? default : _collectionTab switch { "items" => _collectionScreen.TabItems, "records" => _collectionScreen.TabRecords, _ => _collectionScreen.TabAchievements }).FocusAsync(); break;
                    case FocusTarget.Results: await _resultsRegion.FocusAsync(); break;
                    case FocusTarget.ResultsPrimary: await _resultsPrimary.FocusAsync(); break;
                    case FocusTarget.Stage: await _stage.FocusAsync(); break;
                    case FocusTarget.Photo: if (_paused && Running && !_photo) await _photoButton.FocusAsync(); break;
                }
            }
        }
        catch (JSException) { /* Element not rendered yet; focus is best effort. */ }
        catch (JSDisconnectedException) { }
    }

    private async Task InitializeAsync()
    {
        if (_disposed) return;
        _ready = false;
        _loadError = null;
        try
        {
            _module ??= await JS.InvokeAsync<IJSObjectReference>("import", "./dist/journey.js");
            if (_disposed) { await _module.DisposeAsync(); return; }
            // One call replaces the former 4 localStorage reads + 4 setVolume calls.
            try { _settings = await _module.InvokeAsync<JourneySettings>("getSettings") ?? new(); }
            catch (JSException) { _settings = new(); }
            // Text size / contrast apply to the loading screen already.
            await InvokeAsync(StateHasChanged);
            _mode = _settings.LastMode is "zen" or "voyage" ? _settings.LastMode : "libre";
            _self ??= DotNetObjectReference.Create(this);
            _levels = await _module.InvokeAsync<List<JourneyLevelItem>>("initialize", _stage, _self, _hudRoot);
            if (_disposed) return;
            if (_levels.Count > 0)
            {
                // The progression bridge may not be wired yet: a missing export or an
                // empty snapshot leaves _meta null and every biome open (legacy).
                await RefreshMeta();
                _chapterId = PickChapter(_settings.LastChapter);
                // First launch (no save yet): no mode wall, the premise then Chapter I.
                // Without a progression snapshot (bridge not wired) nothing changes.
                if (_meta?.SaveStatus == "new" && !_settings.PremiseSeen)
                {
                    _mode = "voyage";
                    _chapterId = Chapters[0].Id;
                    EnterPremise();
                }
                else
                {
                    _screen = JourneyScreen.Title;
                    _focus = FocusTarget.Title;
                }
                await SelectLevel(PickLevel(_settings.LastLevel));
            }
            else _loadError = "Aucun voyage disponible pour le moment.";
        }
        catch (JSDisconnectedException) when (_disposed) { }
        catch (JSException exception)
        {
            _loadError = $"Chargement impossible : {FriendlyError(exception)}";
            await Console.Error.WriteLineAsync(exception.ToString());
        }
        if (!_disposed) await InvokeAsync(StateHasChanged);
    }

    private string PickLevel(string? preferred)
    {
        if (preferred is not null && _levels.Any(l => l.Id == preferred) && IsUnlocked(preferred)) return preferred;
        return _levels.FirstOrDefault(l => IsUnlocked(l.Id))?.Id ?? _levels[0].Id;
    }

    private MetaBiome? BiomeFor(string levelId) => _meta?.Biomes.GetValueOrDefault(levelId);

    // Unknown to the snapshot (or no snapshot) = open, as before progression.
    private bool IsUnlocked(string levelId) => BiomeFor(levelId)?.Unlocked ?? true;

    private string? BestText(string levelId)
    {
        var best = Math.Max(BiomeFor(levelId)?.Best ?? 0, levelId == _selectedId ? _best : 0);
        var record = BiomeFor(levelId)?.Record;
        if (record is { Score: > 0 }) return $"Record ici : {Format(record.Score)} pts · {Format(Math.Max(best, record.Distance))} m{(record.Medal > 0 ? $" · {record.MedalName}" : "")}";
        return best > 0 ? $"Record ici : {Format(best)} m" : null;
    }

    private async Task SelectLevel(string id)
    {
        if (_disposed || _loadingLevel || Running) return;
        if (!_levels.Any(item => item.Id == id) || _module is null || !IsUnlocked(id)) return;
        if (_ready && id == _selectedId && _sceneLevelId == id && _loadError is null) return;
        var previous = _selectedId;
        if (!await LoadScene(id)) return;
        if (previous != id) _best = 0;
        _selectedId = id;
    }

    // Loads a level into the scene (orchestrator `selectLevel` gate). Libre / Zen
    // selection goes through SelectLevel; a chapter preview loads its biome
    // without changing the Libre selection.
    private async Task<bool> LoadScene(string id)
    {
        var level = _levels.FirstOrDefault(item => item.Id == id);
        if (level is null || _module is null) return false;
        _loadingLevel = true;
        _pendingLevelId = id;
        _loadError = null;
        await InvokeAsync(StateHasChanged);
        try
        {
            await _module.InvokeVoidAsync("selectLevel", id);
            if (_disposed) return false;
            _sceneLevelId = id;
            _levelName = level.Name;
            _accent = level.AccentColor;
            _ready = true;
            _pendingLevelId = null;
            return true;
        }
        catch (JSDisconnectedException) when (_disposed) { return false; }
        catch (JSException exception)
        {
            _loadError = $"Voyage indisponible : {FriendlyError(exception)}";
            await Console.Error.WriteLineAsync(exception.ToString());
            return false;
        }
        finally
        {
            _loadingLevel = false;
            if (!_disposed) await InvokeAsync(StateHasChanged);
        }
    }

    private async Task RetryLoad()
    {
        if (_loadingLevel) return;
        if (_levels.Count > 0 && _pendingLevelId is { } id)
        {
            // A chapter preview may be a biome that Libre has not opened yet.
            if (_mode == "voyage" && !IsUnlocked(id)) await LoadScene(id);
            else await SelectLevel(id);
        }
        else await InitializeAsync();
    }

    private Task Start() => StartRun(null);

    // Flow V4: `seed` replays a terrain seed (« Rejouer cette graine », « Défier mon
    // record »; the record seed brings the ghost); null = a fresh seed.
    private async Task StartRun(long? seed)
    {
        if (_mode == "voyage") { await StartVoyage(_chapterId); return; }
        if (_module is null || !_ready || _loadingLevel || _loadError is not null || _starting || Running) return;
        if (!IsUnlocked(_selectedId)) { Go(JourneyScreen.Modes); return; }
        // After a Voyage run or a chapter preview the scene holds another level.
        if (_sceneLevelId != _selectedId)
        {
            await SelectLevel(_selectedId);
            if (_sceneLevelId != _selectedId || _loadError is not null) return;
        }
        _starting = true;
        try
        {
            // Contract R2: setMode before start. A missing export (bridge not wired)
            // is tolerated; the run is then Libre for the runtime.
            await TryCallVoid("setMode", _mode);
            if (!await _module.InvokeAsync<bool>("start", (_playerName ?? "").Trim(), seed)) return;
            await OnRunStarted(_mode);
            if (_settings.LastMode != _mode || _settings.LastLevel != _selectedId)
            {
                _settings.LastMode = _mode;
                _settings.LastLevel = _selectedId;
                await ApplySettings(new { lastMode = _mode, lastLevel = _selectedId });
            }
        }
        catch (JSException exception)
        {
            _loadError = $"Démarrage impossible : {FriendlyError(exception)}";
            await Console.Error.WriteLineAsync(exception.ToString());
        }
        finally { _starting = false; }
    }

    // Title [Continuer] / hold: Voyage resumes at the first unfinished chapter.
    private Task StartFromTitle() => _mode == "voyage" ? StartVoyage(ResumeChapterId ?? _chapterId) : Start();

    // Voyage run through the orchestrator's `startVoyage(chapterId, name)`
    // (contracts-r2b.md). Chapter I opens on the premise until it has been read.
    // A missing export or a failure stays inline (_voyageNote): Libre and Zen
    // keep working and the error screen is never shown for it.
    private async Task StartVoyage(string? chapterId)
    {
        if (_module is null || !_ready || _loadingLevel || _loadError is not null || _starting || Running) return;
        var chapter = ChapterById(chapterId) ?? ChapterById(ResumeChapterId) ?? Chapters[0];
        _mode = "voyage";
        if (!IsChapterUnlocked(chapter)) { Go(JourneyScreen.Modes); return; }
        _chapterId = chapter.Id;
        if (chapter.Id == Chapters[0].Id && !_settings.PremiseSeen && _screen != JourneyScreen.Premise)
        {
            EnterPremise();
            return;
        }
        _starting = true;
        _voyageNote = null;
        await InvokeAsync(StateHasChanged);
        var started = false;
        try
        {
            await TryCallVoid("setMode", "voyage");
            var result = await _module.InvokeAsync<JsonElement>("startVoyage", chapter.Id, (_playerName ?? "").Trim());
            if (_disposed) return;
            if (result.ValueKind == JsonValueKind.False)
            {
                _voyageNote = "Le voyage n'a pas pu partir. Réessayez dans un instant.";
                return;
            }
            started = true;
            // startVoyage prepared its own scene (the chapter's level and the next ones).
            _sceneLevelId = null;
            _runChapterId = chapter.Id;
            _runMemories = chapter.MemoriesFound;
            await OnRunStarted("voyage");
            if (_settings.LastMode != "voyage" || _settings.LastChapter != chapter.Id)
            {
                _settings.LastMode = "voyage";
                _settings.LastChapter = chapter.Id;
                await ApplySettings(new { lastMode = "voyage", lastChapter = chapter.Id });
            }
        }
        catch (JSDisconnectedException) { }
        catch (JSException exception)
        {
            var missing = exception.Message.Contains("startVoyage", StringComparison.Ordinal)
                && exception.Message.Contains("Could not find", StringComparison.OrdinalIgnoreCase);
            _voyageNote = missing
                ? "Le Voyage n'est pas encore disponible ici. Libre et Zen vous attendent."
                : $"Le voyage n'a pas pu partir : {FriendlyError(exception)}";
            await Console.Error.WriteLineAsync(ErrorText.FirstLine(exception.Message));
        }
        finally
        {
            _starting = false;
            if (!started && !_disposed)
            {
                await TryCallVoid("setMode", "libre");
                // From the premise, land on the chapter list where the note is shown.
                if (_screen == JourneyScreen.Premise) Go(JourneyScreen.Modes);
                await InvokeAsync(StateHasChanged);
            }
        }
    }

    private async Task OnRunStarted(string mode)
    {
        _finished = false;
        _paused = false;
        _started = true;
        _settingsOpen = false;
        _runMode = mode;
        _report = null;
        _resultsSkipped = false;
        _storySkipped = false;
        _distance = _coins = _score = _mastery = 0;
        _comboMultiplier = _comboPoints = 0;
        _finalComboMultiplier = _finalComboPoints = 0;
        _bestCombo = 0;
        _endReason = null; _runSeconds = 0; _bestTrick = null; _bestTrickPoints = 0; _flows = 0; _closeCalls = 0;
        // Keyboard players keep Space for jumping: move focus off the (removed) start button.
        await _stage.FocusAsync();
    }

    private void EnterPremise()
    {
        _settingsOpen = false;
        _screen = JourneyScreen.Premise;
        _storySkipped = false;
        _storyFocusMoved = false;
        _focus = FocusTarget.Premise;
    }

    private async Task BeginFromPremise()
    {
        if (_starting) return;
        if (!_settings.PremiseSeen)
        {
            _settings.PremiseSeen = true;
            await ApplySettings(new { premiseSeen = true });
        }
        await StartVoyage(Chapters[0].Id);
    }

    private void EnterEnding()
    {
        _screen = JourneyScreen.Ending;
        _storySkipped = false;
        _storyFocusMoved = false;
        _focus = FocusTarget.Ending;
        _paused = false;
        _settingsOpen = false;
    }

    private Task FinishEnding() => FinishEndingTo(JourneyScreen.Title);

    private async Task FinishEndingTo(JourneyScreen next)
    {
        if (EpilogueText is not null) await TryCallVoid("markEpilogueSeen");
        _mode = "voyage";
        Go(next);
    }

    private async Task SelectChapter(MetaChapter chapter)
    {
        if (Running || _starting) return;
        if (!IsChapterUnlocked(chapter)) return;
        _chapterId = chapter.Id;
        _voyageNote = null;
        // Preview the chapter's biome behind the menu (same selectLevel gate).
        if (chapter.LevelId is { } levelId && _levels.Any(l => l.Id == levelId) && _sceneLevelId != levelId && !_loadingLevel)
            await LoadScene(levelId);
    }

    private void SkipStory() => _storySkipped = true;

    private void StoryKeyDown(KeyboardEventArgs args)
    {
        if (args.Key is "Tab" or "Shift" or "Escape") return;
        SkipStory();
    }

    // Focus moves to the primary action on key *up* (Space activates on keyup).
    private void PremiseKeyUp(KeyboardEventArgs args)
    {
        if (!_storySkipped || _storyFocusMoved || args.Key is "Tab" or "Shift" or "Escape") return;
        _storyFocusMoved = true;
        _focus = FocusTarget.PremisePrimary;
    }

    private void EndingKeyUp(KeyboardEventArgs args)
    {
        if (!_storySkipped || _storyFocusMoved || args.Key is "Tab" or "Shift" or "Escape") return;
        _storyFocusMoved = true;
        _focus = FocusTarget.EndingPrimary;
    }

    private void Go(JourneyScreen screen)
    {
        if (Running) return;
        _settingsOpen = false;
        _screen = screen;
        _focus = screen switch
        {
            JourneyScreen.Modes => FocusTarget.Modes,
            JourneyScreen.Missions => FocusTarget.Missions,
            JourneyScreen.Collection => FocusTarget.Collection,
            JourneyScreen.Results => FocusTarget.Results,
            _ => FocusTarget.Title
        };
        if (screen == JourneyScreen.Missions) _ = RefreshAndRender();
        if (screen == JourneyScreen.Collection) _ = LoadCollection();
    }

    private Task OpenCollection(string tab)
    {
        _collectionTab = tab;
        Go(JourneyScreen.Collection);
        return Task.CompletedTask;
    }

    private async Task RefreshAndRender()
    {
        await RefreshMeta();
        if (!_disposed) await InvokeAsync(StateHasChanged);
    }

    private static readonly string[] ModeOrder = ["voyage", "libre", "zen"];

    private void SetMode(string mode)
    {
        if (!ModeOrder.Contains(mode)) return;
        _mode = mode;
        if (mode != "voyage") _voyageNote = null;
    }

    // Radio group with roving focus: arrows move selection and focus.
    private void ModeKeyDown(KeyboardEventArgs args)
    {
        var step = args.Key switch { "ArrowRight" or "ArrowDown" => 1, "ArrowLeft" or "ArrowUp" => -1, _ => 0 };
        if (step == 0) return;
        var index = Array.IndexOf(ModeOrder, _mode);
        SetMode(ModeOrder[(index + step + ModeOrder.Length) % ModeOrder.Length]);
        _focus = _mode switch { "zen" => FocusTarget.ModeZen, "voyage" => FocusTarget.ModeVoyage, _ => FocusTarget.ModeLibre };
    }

    private void TabKeyDown(KeyboardEventArgs args)
    {
        if (args.Key is not ("ArrowLeft" or "ArrowRight" or "Home" or "End")) return;
        string[] tabs = ["items", "achievements", "records"];
        var index = Array.IndexOf(tabs, _collectionTab);
        _collectionTab = args.Key switch
        {
            "Home" => tabs[0],
            "End" => tabs[^1],
            "ArrowRight" => tabs[(index + 1) % tabs.Length],
            _ => tabs[(index + tabs.Length - 1) % tabs.Length]
        };
        _focus = FocusTarget.Tab;
    }

    private async Task MenuKeyDown(KeyboardEventArgs args)
    {
        if (args.Key != "Escape" || Running) return;
        if (_settingsOpen) { _settingsOpen = false; return; }
        if (_screen is JourneyScreen.Modes or JourneyScreen.Missions or JourneyScreen.Collection or JourneyScreen.Premise) Go(JourneyScreen.Title);
        else if (_screen == JourneyScreen.Ending) await FinishEnding();
    }

    private void SkipResults()
    {
        if (_resultsSkipped) return;
        _resultsSkipped = true;
    }

    // Flow V4 « encore une »: on the results region itself (not a button), one
    // fresh press of Space / Enter starts a new run, R replays the seed, Échap goes
    // to the menu. Armed only by a non-repeated keydown that happened on this
    // screen after RESULTS_ARM_MS: a key still held from the run (the storm catch
    // often lands mid-hold) never restarts by itself. Buttons keep their own keys.
    private const int RESULTS_ARM_MS = 600;
    private bool _resultsArmed;
    private bool _resultsRegionFocused;
    private long _resultsAt;

    private void ResultsKeyDown(KeyboardEventArgs args)
    {
        if (args.Key is "Tab" or "Shift") return;
        if (!args.Repeat && Stopwatch.GetElapsedTime(_resultsAt).TotalMilliseconds >= RESULTS_ARM_MS) _resultsArmed = true;
        SkipResults();
    }

    private async Task ResultsKeyUp(KeyboardEventArgs args)
    {
        if (args.Key is "Tab" or "Shift") return;
        var armed = _resultsArmed;
        _resultsArmed = false;
        if (armed && _resultsRegionFocused && _runMode != "voyage" && !_starting)
        {
            if (args.Code is "Space" or "Enter" or "NumpadEnter") { await Start(); return; }
            if (args.Code == "KeyR" && _runMode != "zen" && ReplaySeed is { } seed) { await StartRun(seed); return; }
        }
        if (armed && args.Key == "Escape") { Go(JourneyScreen.Title); return; }
        // Otherwise focus moves to the primary action on key *up* (Space activates a button on keyup).
        if (_resultsSkipped && _runMode == "voyage") _focus = FocusTarget.ResultsPrimary;
    }

    private void EnterResults()
    {
        _photo = false;
        _screen = JourneyScreen.Results;
        _resultsSkipped = false;
        _resultsArmed = false;
        _resultsAt = Stopwatch.GetTimestamp();
        _focus = FocusTarget.Results;
        _paused = false;
        _settingsOpen = false;
    }
}
