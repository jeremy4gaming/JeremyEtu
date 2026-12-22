using System.Text.Json;
using AngleSharp.Dom;
using Bunit;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;
using MudBlazorWebAppJeremyEtu.Client.Pages;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Tests;

/// <summary>Drives the whole Horizons page through its markup and its JS callbacks only.</summary>
public sealed class JourneyPageTests : BunitContext
{
    private const string Levels = """
        [{"id":"aube-des-dunes","name":"L'aube des dunes","subtitle":"Sable doux","biome":"dunes","difficulty":1,"accentColor":"#ffcc88"},
         {"id":"les-falaises-roses","name":"Les falaises roses","subtitle":"Roche","biome":"cliffs","difficulty":3,"accentColor":"#ff8899"},
         {"id":"aube-retrouvee","name":"L'aube retrouvée","subtitle":"Finale","biome":"dawn","difficulty":5,"accentColor":"#ffffff"}]
        """;

    private const string Meta = """
        {"profile":{"name":"Ysé","level":2,"into":10,"needed":100,"title":"Voyageur"},
         "missions":[{"id":"m1","scopeLabel":"Libre","text":"Faire 3 saltos","progress":1,"target":3,"xp":40}],
         "biomes":[
           {"levelId":"aube-des-dunes","unlocked":true,"best":1500,"record":{"score":4200,"distance":1500,"seconds":95,"medal":2,"medalName":"Argent","seed":77,"ghost":true}},
           {"levelId":"les-falaises-roses","unlocked":false,"hint":"Terminez le chapitre I."},
           {"levelId":"aube-retrouvee","unlocked":true,"best":300}],
         "medals":[{"name":"Bronze","tier":1,"score":1000},{"name":"Argent","tier":2,"score":4000}],
         "achievements":{"unlocked":1,"total":9},
         "save":{"status":"ok"},
         "story":{"heroine":"Ysé","resume":"ch2","memories":4,"memoryTotal":15,"premise":["Ligne une.","Ligne deux."],"ending":"Il y aura d'autres horizons.",
           "chapters":[
             {"id":"ch1","unlocked":true,"completed":true,"memoriesFound":3,"memoriesTotal":3,"bestSeconds":125},
             {"id":"ch2","unlocked":true,"memoriesFound":1,"memoriesTotal":3},
             {"id":"ch3","unlocked":false},{"id":"ch4","unlocked":false},{"id":"ch5","unlocked":false}]}}
        """;

    private const string Collection = """
        {"cosmetics":[{"id":"c1","slot":"scarf","slotLabel":"Écharpe","name":"Rouge","owned":true},{"id":"c2","slot":"scarf","slotLabel":"Écharpe","name":"Or","hint":"Niveau 9"}],
         "achievements":[{"id":"a1","name":"Envol","text":"Sauter","xp":50,"unlocked":true}]}
        """;

    private static readonly string[] SettingNames = ["data-text", "data-contrast", "data-palette", "data-subs", "data-jump", "data-motion"];
    private static readonly string[] VolumeChannels = ["master", "music", "sfx", "ambient"];

    private readonly JourneyEngineFake _engine = new();
    private readonly Dictionary<string, string> _references = [with(StringComparer.Ordinal)];

    public JourneyPageTests()
    {
        Services.AddSingleton(_engine.Runtime);
        _engine.Reply("getSettings", """{"premiseSeen":true}""");
        _engine.Reply("initialize", Levels);
        _engine.Reply("getMeta", Meta);
        _engine.Reply("getCollection", Collection);
        _engine.Reply("start", "true");
        _engine.Reply("startVoyage", "true");
        _engine.Reply("enterPhoto", "true");
    }

    // ------------------------------------------------------------------ loading
    [Fact]
    public void AReturningPlayerLandsOnTheTitleWithTheirLastModeAndLevel()
    {
        _engine.Reply("getSettings", """{"premiseSeen":true,"lastMode":"zen","lastLevel":"aube-retrouvee","textSize":125,"hudContrast":"high","palette":"colorblind","subtitleSize":"l","jumpMode":"toggle","reducedMotion":"on"}""");
        var cut = RenderPage();

        Assert.Equal("title", Screen(cut));
        Assert.Contains("Zen · L'aube retrouvée", Text(cut, ".journey-context"), StringComparison.Ordinal);
        Assert.Equal(["selectLevel(\"aube-retrouvee\")"], _engine.CallsTo("selectLevel"));
        Assert.True(HasFocus(cut, "#journey-wordmark"));
        Assert.Equal(["125", "high", "colorblind", "l", "toggle", "on"], SettingAttributes(cut));
        Assert.Equal("false", cut.Find(".journey").GetAttribute("data-busy"));
    }

    [Fact]
    public void ALockedLastLevelFallsBackToTheFirstOpenOne()
    {
        _engine.Reply("getSettings", """{"premiseSeen":true,"lastLevel":"les-falaises-roses"}""");
        var cut = RenderPage();
        Assert.Equal(["selectLevel(\"aube-des-dunes\")"], _engine.CallsTo("selectLevel"));
        Assert.Contains("Record ici : 4\u202F200 pts · 1\u202F500 m · Argent", Text(cut, ".journey-title-record"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AFailedEngineShowsAnErrorThatCanBeRetried()
    {
        _engine.Fail("initialize", new JSException("WebGPU absent\n   at x"));
        var cut = RenderPage();
        Assert.Equal("error", Screen(cut));
        Assert.Equal("Chargement impossible : WebGPU absent", Text(cut, "[role=alert]"));
        Assert.True(HasFocus(cut, ".journey-state .journey-start"));

        _engine.Reply("initialize", Levels);
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.Equal("title", Screen(cut));
    }

    [Fact]
    public async Task AFailedLevelIsRetriedWithoutReloadingTheEngine()
    {
        _engine.Fail("selectLevel", new JSException("404"));
        var cut = RenderPage();
        Assert.Equal("Voyage indisponible : 404", Text(cut, "[role=alert]"));

        _engine.Reply("selectLevel", "null");
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.Equal("title", Screen(cut));
        Assert.Single(_engine.CallsTo("initialize"));
        Assert.Equal(2, _engine.CallsTo("selectLevel").Length);
    }

    [Fact]
    public void AnEmptyLevelListIsReported()
    {
        _engine.Reply("initialize", "[]");
        Assert.Equal("Aucun voyage disponible pour le moment.", Text(RenderPage(), "[role=alert]"));
    }

    [Fact]
    public async Task ThePageWorksWithoutProgressionNorStoredSettings()
    {
        _engine.Fail("getSettings", new JSException("storage"));
        _engine.Fail("getMeta", new JSException("missing"));
        var cut = RenderPage();
        Assert.Equal("title", Screen(cut));
        await ButtonAsync(cut, "Choisir un mode");
        Assert.Empty(cut.FindAll(".journey-level.is-locked"));
        await cut.Find("[data-mode=voyage]").ClickAsync();
        Assert.Equal(5, cut.FindAll(".journey-chapter").Count);
        Assert.Equal(4, cut.FindAll(".journey-chapter.is-locked").Count);
    }

    // ------------------------------------------------------------------ prologue
    [Fact]
    public async Task TheFirstLaunchOpensThePrologueThenChapterOne()
    {
        _engine.Reply("getSettings", "{}");
        _engine.Reply("getMeta", Meta.Replace("\"ok\"", "\"new\"", StringComparison.Ordinal));
        var cut = RenderPage();

        Assert.Equal("premise", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-premise-title"));
        Assert.Equal(["Ligne une.", "Ligne deux."], cut.FindAll(".journey-premise-text p").Select(p => p.TextContent));

        await cut.Find(".journey-premise").KeyDownAsync(new KeyboardEventArgs { Key = "Tab" });
        Assert.DoesNotContain("is-skipped", cut.Find(".journey-premise").ClassName, StringComparison.Ordinal);
        await cut.Find(".journey-premise").KeyDownAsync(new KeyboardEventArgs { Key = " " });
        await cut.Find(".journey-premise").KeyUpAsync(new KeyboardEventArgs { Key = " " });
        Assert.Contains("is-skipped", cut.Find(".journey-premise").ClassName, StringComparison.Ordinal);
        Assert.True(HasFocus(cut, ".journey-premise .journey-start"));

        await cut.Find(".journey-premise .journey-start").ClickAsync();
        Assert.Equal("play", Screen(cut));
        Assert.Equal(["applySettings({\"premiseSeen\":true})", "setMode(\"voyage\")", "startVoyage(\"ch1\",\"Voyageur\")", "applySettings({\"lastMode\":\"voyage\",\"lastChapter\":\"ch1\"})"],
            _engine.Calls.Where(c => !c.StartsWith("get", StringComparison.Ordinal)).Skip(2));
        Assert.True(HasFocus(cut, ".journey-stage"));
    }

    [Fact]
    public async Task EscapeLeavesThePrologue()
    {
        _engine.Reply("getSettings", "{}");
        _engine.Reply("getMeta", Meta.Replace("\"ok\"", "\"new\"", StringComparison.Ordinal));
        var cut = RenderPage();
        await EscapeAsync(cut);
        Assert.Equal("title", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-wordmark"));
        Assert.Contains("Voyage · chapitre II — Le vent", Text(cut, ".journey-context"), StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ modes
    [Fact]
    public async Task ModesFollowTheArrowKeysAndMoveTheFocus()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        Assert.Equal("modes", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-modes-title"));
        Assert.Equal("libre", SelectedMode(cut));

        await cut.Find(".journey-modes").KeyDownAsync(new KeyboardEventArgs { Key = "ArrowRight" });
        Assert.Equal("zen", SelectedMode(cut));
        Assert.True(HasFocus(cut, "[data-mode=zen]"));
        await cut.Find(".journey-modes").KeyDownAsync(new KeyboardEventArgs { Key = "ArrowRight" });
        Assert.Equal("voyage", SelectedMode(cut));
        Assert.True(HasFocus(cut, "[data-mode=voyage]"));
        await cut.Find(".journey-modes").KeyDownAsync(new KeyboardEventArgs { Key = "ArrowLeft" });
        Assert.Equal("zen", SelectedMode(cut));
        await cut.Find(".journey-modes").KeyDownAsync(new KeyboardEventArgs { Key = "a" });
        Assert.Equal("zen", SelectedMode(cut));

        await EscapeAsync(cut);
        Assert.Equal("title", Screen(cut));
    }

    [Fact]
    public async Task ALandscapeIsSelectedOnlyWhenUnlocked()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await cut.FindAll(".journey-level")[1].ClickAsync();
        Assert.Single(_engine.CallsTo("selectLevel"));
        await cut.FindAll(".journey-level")[2].ClickAsync();
        Assert.Equal("selectLevel(\"aube-retrouvee\")", _engine.CallsTo("selectLevel")[^1]);
        Assert.Equal("true", cut.FindAll(".journey-level")[2].GetAttribute("aria-pressed"));
        Assert.Contains("--journey-accent:#ffffff", cut.Find(".journey").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("difficulté 5 sur 5", cut.FindAll(".journey-level")[2].TextContent, StringComparison.Ordinal);

        await ButtonAsync(cut, "Partir en Libre");
        Assert.Equal(["start(\"Voyageur\",null)"], _engine.CallsTo("start"));
        Assert.Equal("applySettings({\"lastMode\":\"libre\",\"lastLevel\":\"aube-retrouvee\"})", _engine.CallsTo("applySettings")[^1]);
    }

    [Fact]
    public async Task ARecordCanBeChallengedOnItsOwnSeed()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await ButtonAsync(cut, "Défier mon record");
        Assert.Equal("play", Screen(cut));
        Assert.Equal(["start(\"Voyageur\",77)"], _engine.CallsTo("start"));
        Assert.Equal(["setMode(\"libre\")"], _engine.CallsTo("setMode"));
    }

    [Fact]
    public async Task ChaptersPreviewTheirLandscapeAndStartTheVoyage()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await cut.Find("[data-mode=voyage]").ClickAsync();
        await cut.FindAll(".journey-chapter")[2].ClickAsync();
        Assert.Single(_engine.CallsTo("selectLevel"));
        await cut.FindAll(".journey-chapter")[1].ClickAsync();
        Assert.Equal("selectLevel(\"les-falaises-roses\")", _engine.CallsTo("selectLevel")[^1]);
        await ButtonAsync(cut, "Partir · chapitre II");
        Assert.Equal(["startVoyage(\"ch2\",\"Voyageur\")"], _engine.CallsTo("startVoyage"));
        Assert.Equal("play", Screen(cut));
    }

    [Theory]
    [InlineData("Could not find 'startVoyage' ('startVoyage' was undefined).", "Le Voyage n'est pas encore disponible ici.")]
    [InlineData("réseau", "Le voyage n'a pas pu partir : réseau")]
    [InlineData(null, "Le voyage n'a pas pu partir. Réessayez dans un instant.")]
    public async Task AVoyageThatCannotStartLeavesANoteInsteadOfAnErrorScreen(string? failure, string note)
    {
        if (failure is null) _engine.Reply("startVoyage", "false");
        else _engine.Fail("startVoyage", new JSException(failure));
        _engine.Reply("getSettings", """{"premiseSeen":true,"lastMode":"voyage"}""");
        var cut = RenderPage();
        await ButtonAsync(cut, "Continuer le voyage");
        Assert.Equal("title", Screen(cut));
        Assert.Contains(note, Text(cut, "[role=alert]"), StringComparison.Ordinal);
        Assert.Equal("setMode(\"libre\")", _engine.CallsTo("setMode")[^1]);
    }

    [Fact]
    public async Task ARunThatFailsToStartShowsTheErrorScreen()
    {
        _engine.Fail("start", new JSException("audio"));
        var cut = RenderPage();
        await cut.Find(".journey-start").ClickAsync();
        Assert.Equal("Démarrage impossible : audio", Text(cut, "[role=alert]"));
    }

    [Fact]
    public async Task HoldingTheKeyOnTheTitleStartsARun()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await cut.InvokeAsync(() => cut.Instance.OnTitleHold());
        Assert.Equal("modes", Screen(cut));
        await EscapeAsync(cut);
        await cut.InvokeAsync(() => cut.Instance.OnTitleHold());
        Assert.Equal("play", Screen(cut));
    }

    // ------------------------------------------------------------------ pause
    [Fact]
    public async Task PausingShowsTheRunAndResumingReturnsTheFocusToTheScene()
    {
        var cut = await StartRunAsync();
        _engine.Reply("togglePause", "true");
        await cut.Find(".journey-pause").ClickAsync();
        await SummaryAsync(cut, """{"phase":"paused","mode":"libre","distance":1234,"score":900,"mastery":5,"comboMultiplier":3,"comboPoints":120,"online":2}""");
        Assert.True(HasFocus(cut, ".journey-pause-card .journey-start"));
        Assert.Equal("1\u202F234 m parcourus · 900 points (+120 en jeu ×3) · défis 2/3 · 2 voyageurs en route.", Text(cut, "#journey-pause-summary"));

        await ButtonAsync(cut, "Réglages");
        Assert.NotEmpty(cut.FindAll("#journey-pause-settings"));

        _engine.Reply("togglePause", "false");
        await ButtonAsync(cut, "Reprendre le voyage");
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        Assert.True(HasFocus(cut, ".journey-stage"));
    }

    [Fact]
    public async Task PhotoModeHidesThePauseDialogAndGivesItBack()
    {
        var cut = await StartRunAsync();
        await cut.InvokeAsync(() => cut.Instance.SetPaused(true));
        await ButtonAsync(cut, "Mode photo");
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        Assert.Single(_engine.CallsTo("enterPhoto"));

        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(false));
        Assert.True(HasFocus(cut, "[aria-keyshortcuts=P]"));

        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(true));
        await cut.InvokeAsync(() => cut.Instance.SetPaused(false));
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        Assert.True(HasFocus(cut, ".journey-stage"));

        await cut.InvokeAsync(() => cut.Instance.SetPaused(true));
        Assert.True(HasFocus(cut, ".journey-pause-card .journey-start"));
    }

    [Fact]
    public async Task ThePauseSummaryFollowsTheMode()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, """{"phase":"paused","mode":"zen","online":1}""");
        await cut.InvokeAsync(() => cut.Instance.SetPaused(true));
        Assert.Equal("Le vent attend. Rien ne presse · 1 voyageur en route.", Text(cut, "#journey-pause-summary"));
        await SummaryAsync(cut, """{"phase":"paused","mode":"voyage","chapterId":"ch2","memoriesFound":2,"coins":12,"online":1}""");
        Assert.Equal("Chapitre II · Le vent · souvenirs 2/3 · 12 éclats de lumière · 1 voyageur en route.", Text(cut, "#journey-pause-summary"));
    }

    [Fact]
    public async Task EndingTheRunFromThePauseOpensTheResults()
    {
        var cut = await StartRunAsync();
        await cut.InvokeAsync(() => cut.Instance.SetPaused(true));
        await ButtonAsync(cut, "Terminer la course");
        Assert.Single(_engine.CallsTo("endRun"));
        Assert.Equal("results", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-results"));
    }

    // ------------------------------------------------------------------ results
    private const string LibreFinish = """
        {"phase":"finished","mode":"libre","reason":"storm","distance":2100,"score":5400,"coins":31,"best":2100,"mastery":3,"seconds":131,"bestTrick":"Double salto",
         "bestTrickPoints":900,"flows":2,"closeCalls":4,"finalComboMultiplier":2,"finalComboPoints":80,"maxComboMultiplier":4,
         "meta":{"newBest":true,"bestMultiplier":6,"levelUp":true,"levelAfter":3,"seed":991,"ghost":true,
           "xp":{"distance":40,"mastery":20,"total":60},"missions":[{"id":"m1","text":"Faire 3 saltos"}],"completedMissions":["m1"],
           "achievements":["a1"],"unlocks":["c1"],"biomes":["les-falaises-roses"],
           "records":{"score":{"value":5400,"previous":4200,"delta":1200,"isNew":true},"distance":{"value":2100,"previous":1500,"delta":600,"isNew":true},
             "seconds":{"value":131,"previous":95,"delta":36,"isNew":true},"combo":{"value":6,"isNew":true},"trick":{"points":900,"isNew":true}},
           "medal":{"tier":2,"name":"Argent","previous":1,"isNew":true,"next":{"tier":3,"name":"Or","score":9000,"remaining":3600}},
           "challenges":[{"id":"x","label":"Deux flows","done":true,"xp":20},{"id":"y","label":"Cinq ravins","progress":2,"target":5},{"id":"z","label":"Au ras","target":1}]}}
        """;

    [Fact]
    public async Task LibreResultsDetailRecordsMedalChallengesAndRewards()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, LibreFinish);

        Assert.Equal("results", Screen(cut));
        Assert.Equal("La tempête t'a rattrapée.", Text(cut, "#journey-results-title"));
        Assert.Equal("La tempête t'a rattrapée. Course terminée : 2\u202F100 mètres en 2:11, 5\u202F400 points, 2 défis sur 3, médaille Argent (nouvelle), nouveau record de points, plus 1\u202F200, "
            + "meilleure figure Double salto, 2 flows, 4 passages au ras, nouveau record de distance, niveau 3 atteint, 1 mission réussie.", Text(cut, ".journey-results [role=status]"));
        Assert.Contains("×6", Text(cut, ".journey-results-stats"), StringComparison.Ordinal);
        Assert.Contains("Mission réussie · « Faire 3 saltos »", Text(cut, ".journey-rewards"), StringComparison.Ordinal);
        Assert.Contains("Succès · Envol", Text(cut, ".journey-rewards"), StringComparison.Ordinal);
        Assert.Contains("Débloqué · Rouge", Text(cut, ".journey-rewards"), StringComparison.Ordinal);
        Assert.Contains("Paysage ouvert · Les falaises roses", Text(cut, ".journey-rewards"), StringComparison.Ordinal);
        Assert.Contains("encore 3\u202F600", Text(cut, ".journey-medal-next"), StringComparison.Ordinal);
        Assert.Equal(3, cut.FindAll(".journey-results-challenges li").Count);

        await ButtonAsync(cut, "Rejouer la graine · avec ton fantôme");
        Assert.Equal("start(\"Voyageur\",991)", _engine.CallsTo("start")[^1]);
    }

    [Fact]
    public async Task ZenResultsShowNoScore()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, """{"phase":"finished","mode":"zen","distance":800}""");
        Assert.Equal("Le vent vous a porté 800 m.", Text(cut, "#journey-results-title"));
        Assert.Empty(cut.FindAll(".journey-results-hero"));
        await ButtonAsync(cut, "Changer de mode");
        Assert.Equal("modes", Screen(cut));
    }

    [Fact]
    public async Task AVoyageHaltListsTheChaptersAndResumesAtTheNextOne()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, """
            {"phase":"finished","mode":"voyage","chapterId":"ch2","coins":40,
             "meta":{"nextChapter":"ch2","memories":["a","b"],"xp":{"chapter":50},"chapters":[{"chapterId":"ch1","seconds":130,"newBest":true,"memoriesFound":2}]}}
            """);
        Assert.Equal("Halte · chapitre II, Le vent", Text(cut, "#journey-results-title"));
        Assert.Equal("Halte du voyage au chapitre II, Le vent : 1 chapitre achevé, 2 souvenirs, 40 éclats de lumière.", Text(cut, ".journey-results [role=status]"));
        Assert.Contains("souvenirs 2/3 · 2:10 · meilleur temps", Text(cut, ".journey-arrivals"), StringComparison.Ordinal);
        await cut.Find(".journey-results").KeyDownAsync(new KeyboardEventArgs { Key = " ", Code = "Space" });
        await cut.Find(".journey-results").KeyUpAsync(new KeyboardEventArgs { Key = " ", Code = "Space" });
        Assert.True(HasFocus(cut, ".journey-results .journey-start"));
        await ButtonAsync(cut, "Reprendre · chapitre II");
        Assert.Equal(["startVoyage(\"ch2\",\"Voyageur\")"], _engine.CallsTo("startVoyage"));
    }

    [Theory]
    [InlineData("Space", " ", "start(\"Voyageur\",null)", "play")]
    [InlineData("KeyR", "r", "start(\"Voyageur\",991)", "play")]
    [InlineData("Escape", "Escape", null, "title")]
    public async Task AFreshKeyOnTheResultsPlaysAgainReplaysOrLeaves(string code, string key, string? call, string screen)
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, LibreFinish);
        await cut.Find(".journey-results").TriggerEventAsync("onfocus", new FocusEventArgs());

        // A key still held from the run never restarts by itself.
        await cut.Find(".journey-results").KeyDownAsync(new KeyboardEventArgs { Key = key, Code = code });
        await cut.Find(".journey-results").KeyUpAsync(new KeyboardEventArgs { Key = key, Code = code });
        Assert.Equal("results", Screen(cut));
        Assert.Contains("is-skipped", cut.Find(".journey-results").ClassName, StringComparison.Ordinal);

        await Task.Delay(650, Xunit.TestContext.Current.CancellationToken);
        await cut.Find(".journey-results").KeyDownAsync(new KeyboardEventArgs { Key = key, Code = code });
        await cut.Find(".journey-results").KeyUpAsync(new KeyboardEventArgs { Key = key, Code = code });
        Assert.Equal(screen, Screen(cut));
        if (call is not null) Assert.Equal(call, _engine.CallsTo("start")[^1]);
    }

    [Fact]
    public async Task ALateReportDoesNotBringBackAPlayerWhoLeftTheResults()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, """{"phase":"finished","mode":"libre","distance":900}""");
        await ButtonAsync(cut, "Menu");
        await SummaryAsync(cut, LibreFinish);
        Assert.Equal("title", Screen(cut));
    }

    // ------------------------------------------------------------------ ending
    [Fact]
    public async Task ReachingTheLastChapterPlaysTheEndingThenReturnsToTheTitle()
    {
        var cut = await StartRunAsync();
        const string arrival = """{"phase":"finished","mode":"voyage","reason":"arrival","coins":88,"meta":{"arrival":true,"epilogue":true,"levelUp":true,"levelAfter":4,"xp":{"total":300}}}""";
        await SummaryAsync(cut, arrival);
        Assert.Equal("ending", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-ending"));
        Assert.Equal("Il y aura d'autres horizons.", Text(cut, "#journey-ending-title"));
        Assert.Contains("La caravane traverse", Text(cut, ".journey-epilogue"), StringComparison.Ordinal);

        // The progression report may arrive in a second summary: the ending is not restarted.
        await cut.Find(".journey-ending").KeyDownAsync(new KeyboardEventArgs { Key = "a" });
        await cut.Find(".journey-ending").KeyUpAsync(new KeyboardEventArgs { Key = "a" });
        Assert.True(HasFocus(cut, ".journey-ending .journey-start"));
        await SummaryAsync(cut, arrival);
        Assert.Contains("is-skipped", cut.Find(".journey-ending").ClassName, StringComparison.Ordinal);

        await ButtonAsync(cut, "Continuer");
        Assert.Single(_engine.CallsTo("markEpilogueSeen"));
        Assert.Equal("title", Screen(cut));
        Assert.StartsWith("Voyage", Text(cut, ".journey-context"), StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ missions, collection
    [Fact]
    public async Task MissionsAreSwappedThenRefreshed()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Missions");
        Assert.True(HasFocus(cut, "#journey-missions-title"));
        var refreshes = _engine.CallsTo("getMeta").Length;
        await ButtonAsync(cut, "Changer");
        Assert.Equal(["swapMission(\"m1\")"], _engine.CallsTo("swapMission"));
        Assert.Equal(refreshes + 1, _engine.CallsTo("getMeta").Length);
        await ButtonAsync(cut, "Succès 1 / 9");
        Assert.Equal("collection", Screen(cut));
        Assert.NotEmpty(cut.FindAll("#journey-panel-achievements"));
    }

    [Fact]
    public async Task CollectionTabsFollowTheKeyboardAndItemsAreEquipped()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Collection");
        Assert.True(HasFocus(cut, "#journey-collection-title"));
        await cut.Find(".journey-tile button").ClickAsync();
        Assert.Equal(["equipCosmetic(\"scarf\",\"c1\")"], _engine.CallsTo("equipCosmetic"));

        foreach (var (key, tab) in new[] { ("ArrowRight", "achievements"), ("End", "records"), ("ArrowRight", "items"), ("ArrowLeft", "records"), ("Home", "items") })
        {
            await cut.Find("[role=tablist]").KeyDownAsync(new KeyboardEventArgs { Key = key });
            Assert.Equal($"journey-tab-{tab}", cut.Find("[role=tab][aria-selected=true]").Id);
            Assert.True(HasFocus(cut, $"#journey-tab-{tab}"));
        }
        await ButtonAsync(cut, "Retour");
        Assert.Equal("title", Screen(cut));
    }

    [Fact]
    public async Task ProgressionPushedByTheEngineRefreshesTheMenus()
    {
        var cut = RenderPage();
        await cut.InvokeAsync(() => cut.Instance.OnMeta(JsonElement.Parse("""{"unseen":3}""")));
        Assert.Equal("3 nouveaux", Text(cut, ".journey-new"));
        await cut.InvokeAsync(() => cut.Instance.OnMeta(JsonElement.Parse("[]")));
        Assert.Equal("3 nouveaux", Text(cut, ".journey-new"));
    }

    [Fact]
    public async Task ProgressionPushedDuringARunWaitsForTheNextMenu()
    {
        var cut = await StartRunAsync();
        var renders = cut.RenderCount;
        await cut.InvokeAsync(() => cut.Instance.OnMeta(JsonElement.Parse("""{"unseen":3}""")));
        Assert.Equal(renders, cut.RenderCount);
    }

    // ------------------------------------------------------------------ settings
    [Fact]
    public async Task EverySettingIsAppliedToThePageAndSentToTheEngine()
    {
        var cut = RenderPage();
        await cut.Find(".journey-settings-toggle").ClickAsync();
        Assert.Equal("true", cut.Find(".journey").GetAttribute("data-busy"));

        foreach (var (label, patch) in new[]
        {
            ("Appui pour basculer", "{\"jumpMode\":\"toggle\"}"), ("Gauche", "{\"touchButton\":\"left\"}"), ("150 %", "{\"textSize\":150}"),
            ("Renforcé", "{\"hudContrast\":\"high\"}"), ("Adaptées au daltonisme", "{\"palette\":\"colorblind\"}"), ("Grands", "{\"subtitleSize\":\"l\"}"),
            ("Réduites", "{\"reducedMotion\":\"on\"}"), ("Réduits", "{\"graphics\":\"reduced\"}")
        })
        {
            await cut.FindAll(".journey-choice button").Single(b => b.TextContent == label).ClickAsync();
            Assert.Equal($"applySettings({patch})", _engine.CallsTo("applySettings")[^1]);
            Assert.Equal("true", cut.FindAll(".journey-choice button").Single(b => b.TextContent == label).GetAttribute("aria-pressed"));
        }
        foreach (var (index, channel) in VolumeChannels.Index())
        {
            await cut.FindAll("#journey-settings input[type=range]")[index].InputAsync("45");
            Assert.Equal($"applySettings({{\"volumes\":{{\"{channel}\":45}}}})", _engine.CallsTo("applySettings")[^1]);
        }
        Assert.Equal(["45", "45", "45", "45"], cut.FindAll("#journey-settings .journey-value").Select(v => v.TextContent));
        Assert.Equal(["150", "high", "colorblind", "l", "toggle", "on"], SettingAttributes(cut));

        await cut.Find(".journey-sound").ClickAsync();
        Assert.Equal("applySettings({\"sound\":false})", _engine.CallsTo("applySettings")[^1]);
        Assert.Contains("Muet", Text(cut, ".journey-sound"), StringComparison.Ordinal);

        await cut.Find("#journey-settings input[maxlength='24']").ChangeAsync(" Nova ");
        await cut.Find("#journey-settings").KeyDownAsync(new KeyboardEventArgs { Key = "Escape" });
        Assert.Empty(cut.FindAll("#journey-settings"));
        await cut.Find(".journey-menu .journey-start").ClickAsync();
        Assert.Equal(["start(\"Nova\",null)"], _engine.CallsTo("start"));
    }

    [Fact]
    public async Task TheArtPanelForwardsItsSliders()
    {
        var cut = RenderPage();
        await cut.FindAll("#journey-art-panel input")[3].InputAsync("0.02");
        Assert.Equal(["setArtSetting(\"fogDensity\",0.02)"], _engine.CallsTo("setArtSetting"));
    }

    // ------------------------------------------------------------------ disposal
    [Fact]
    public async Task LeavingThePageReleasesTheEngineAndIgnoresLateCallbacks()
    {
        var page = RenderPage().Instance;
        await page.DisposeAsync();
        Assert.Single(_engine.CallsTo("dispose"));
        Assert.True(_engine.Disposed);
        await page.SetPaused(true);
        await page.OnPhotoMode(true);
        await page.OnTitleHold();
        await page.OnMeta(JsonElement.Parse("{}"));
        Assert.Empty(_engine.CallsTo("start"));
    }

    [Fact]
    public async Task LeavingDuringTheDownloadReleasesTheEngineWithoutStoppingAnotherVisit()
    {
        var download = _engine.HoldImport();
        var page = Render<Journey>().Instance;
        await page.DisposeAsync();
        download.SetResult();
        await Task.Yield();
        SpinWait.SpinUntil(() => _engine.Disposed, TimeSpan.FromSeconds(5));
        Assert.True(_engine.Disposed);
        Assert.Empty(_engine.Calls);
    }

    [Fact]
    public async Task AnEngineThatNeverAnswersEndsOnTheErrorScreen()
    {
        _engine.Fail("initialize", new TaskCanceledException());
        var cut = RenderPage();
        Assert.Equal("Chargement impossible : le moteur ne répond pas.", Text(cut, "[role=alert]"));

        _engine.Reply("initialize", "\"pas une liste\"");
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.StartsWith("Chargement impossible", Text(cut, "[role=alert]"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AClosedCircuitDoesNotBreakThePage()
    {
        var cut = await StartRunAsync();
        _engine.Fail("togglePause", new JSDisconnectedException("closed"));
        _engine.Fail("dispose", new JSDisconnectedException("closed"));
        await cut.Find(".journey-pause").ClickAsync();
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        await cut.Instance.DisposeAsync();
    }

    private async Task<IRenderedComponent<Journey>> StartRunAsync()
    {
        var cut = RenderPage();
        await cut.Find(".journey-start").ClickAsync().ConfigureAwait(true);
        Assert.Equal("play", Screen(cut));
        return cut;
    }

    private static Task SummaryAsync(IRenderedComponent<Journey> cut, string json) => cut.InvokeAsync(() =>
        cut.Instance.OnRunSummary(JsonSerializer.Deserialize<JourneyRunSummary>(json, JsonSerializerOptions.Web)!));

    private static Task ButtonAsync(IRenderedComponent<Journey> cut, string label) =>
        cut.FindAll("button").First(b => b.TextContent.Trim().StartsWith(label, StringComparison.Ordinal)).ClickAsync();

    private static Task EscapeAsync(IRenderedComponent<Journey> cut) =>
        cut.Find(".journey-menu").KeyDownAsync(new KeyboardEventArgs { Key = "Escape" });

    private static string? Screen(IRenderedComponent<Journey> cut) => cut.Find(".journey").GetAttribute("data-screen");

    private static IEnumerable<string?> SettingAttributes(IRenderedComponent<Journey> cut) => SettingNames.Select(cut.Find(".journey").GetAttribute);

    private static string? SelectedMode(IRenderedComponent<Journey> cut) => cut.Find("[role=radio][aria-checked=true]").GetAttribute("data-mode");

    private static string Text(IRenderedComponent<Journey> cut, string selector) => cut.Find(selector).TextContent.Trim();

    private IRenderedComponent<Journey> RenderPage()
    {
        var cut = Render<Journey>();
        Track(cut);
        cut.OnMarkupUpdated += (_, _) => Track(cut);
        return cut;
    }

    // bUnit only prints an element reference in the render that creates it: remember which element it was.
    private void Track(IRenderedComponent<Journey> cut)
    {
        foreach (var element in cut.FindAll("[tabindex], button"))
        {
            if (element.Attributes.FirstOrDefault(a => a.Name.EndsWith("elementreference", StringComparison.OrdinalIgnoreCase)) is { Value.Length: > 0 } reference)
                _references[reference.Value] = Describe(element);
        }
    }

    private bool HasFocus(IRenderedComponent<Journey> cut, string selector) =>
        selector == ".journey-stage"
            ? _engine.FocusedElement == _engine.Stage
            : _references.GetValueOrDefault(_engine.FocusedElement ?? "") == Describe(cut.Find(selector));

    private static string Describe(IElement element) =>
        string.Join('|', element.TagName, element.Id, element.ClassName?.Split(' ')[0], element.GetAttribute("data-mode"), element.GetAttribute("aria-keyshortcuts"));
}
