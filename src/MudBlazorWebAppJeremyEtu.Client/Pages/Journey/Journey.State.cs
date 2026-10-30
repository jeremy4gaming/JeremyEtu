using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;

namespace MudBlazorWebAppJeremyEtu.Client.Pages;

public partial class Journey
{
    private ElementReference _stage;
    private ElementReference _hudRoot;
    private ElementReference _pauseButton;
    private ElementReference _resumeButton;
    private ElementReference _photoButton;
    private ElementReference _retryButton;
    private ElementReference _resultsRegion;
    private ElementReference _resultsPrimary;
    private ElementReference _premiseHeading;
    private ElementReference _premisePrimary;
    private ElementReference _endingRegion;
    private ElementReference _endingPrimary;
    private readonly Dictionary<string, ElementReference> _modeRefs = [];
    private TitleScreen? _titleScreen;
    private SheetHead? _modesHead;
    private MissionsScreen? _missionsScreen;
    private CollectionScreen? _collectionScreen;
    private IJSObjectReference? _module;
    private DotNetObjectReference<Journey>? _self;
    private bool _disposed;
    private bool _ready;
    private bool _loadingLevel;
    private bool _starting;
    private string? _pendingLevelId;
    private string? _loadError;
    private bool _started;
    private bool _finished;
    private bool _paused;
    private bool _photo;                 // photo mode (runtime/PhotoMode.js): pause dialog hidden, run still paused
    private bool _settingsOpen;
    private JourneySettings _settings = new();
    private int _distance;
    private int _coins;
    private int _score;
    private int _best;
    private int _online = 1;
    private string _playerName = "Voyageur";
    private string _levelName = "L'aube des dunes";
    private string _accent = "#ffe1a0";
    private int _mastery;
    private int _comboMultiplier;
    private int _comboPoints;
    private int _finalComboMultiplier;
    private int _finalComboPoints;
    private int _bestCombo;
    // Horizons 3.0 Flow V3: end reason ('storm' = the Libre storm caught the rider)
    // and the run data of the results card (Hud.pushSummary; records are V4).
    private string? _endReason;
    private double _runSeconds;
    private string? _bestTrick;
    private int _bestTrickPoints;
    private int _flows;
    private int _closeCalls;
    // Screens (presentation.md §5.4). Loading / error are derived from the load state.
    private JourneyScreen _screen = JourneyScreen.Title;
    private FocusTarget _focus = FocusTarget.None;
    private string _mode = "libre";      // selected for the next run: 'voyage' | 'libre' | 'zen'
    private string _runMode = "libre";   // mode of the current / last run
    private MetaView? _meta;             // progression snapshot (null until the bridge answers)
    private CollectionData? _collection;
    private bool _collectionLoading;
    private bool _metaBusy;
    private string _collectionTab = "items";
    private RunReport? _report;
    private bool _resultsSkipped;
    // Voyage (R2b): chapter picked for the next run, chapter under the rider
    // (pause) / where the last run stopped, and the scene currently loaded.
    private string _chapterId = "ch1";
    private string? _runChapterId;
    private int _runMemories;
    private string? _sceneLevelId;
    private bool _storySkipped;          // premise / ending: every stage shown
    private bool _storyFocusMoved;       // focus sent to the primary action once after a skip
    private string? _voyageNote;         // startVoyage missing or failed (inline, never the error screen)
    private bool _pauseFocused;
    private bool _errorFocused;
    private static readonly System.Globalization.CultureInfo French = System.Globalization.CultureInfo.GetCultureInfo("fr-FR");
    private bool Running => _started && !_finished;
    private bool Busy => _loadingLevel || _starting || _settingsOpen || !_ready;
    private int MasteryCount => System.Numerics.BitOperations.PopCount((uint)_mastery);
    private static string Format(int value) => JourneyText.Format(value);
    private static string Format(long value) => JourneyText.Format(value);
    private string _selectedId = "aube-des-dunes";
    private List<JourneyLevelItem> _levels = [];

    public enum JourneyScreen { Title, Modes, Missions, Collection, Results, Premise, Ending }
    private enum FocusTarget
    {
        None, Title, Modes, ModeVoyage, ModeLibre, ModeZen, Missions, Collection, Tab, Results, ResultsPrimary, Stage,
        Premise, PremisePrimary, Ending, EndingPrimary, Photo
    }

    private string ScreenName => Running ? "play"
        : _loadError is not null ? "error"
        : _levels.Count == 0 ? "loading"
        : _screen switch
        {
            JourneyScreen.Modes => "modes",
            JourneyScreen.Missions => "missions",
            JourneyScreen.Collection => "collection",
            JourneyScreen.Results => "results",
            JourneyScreen.Premise => "premise",
            JourneyScreen.Ending => "ending",
            _ => "title"
        };

    private static string ModeLabel(string mode) => mode switch { "zen" => "Zen", "voyage" => "Voyage", _ => "Libre" };

    private static string Icon(string name) => JourneyText.Icon(name);
}
