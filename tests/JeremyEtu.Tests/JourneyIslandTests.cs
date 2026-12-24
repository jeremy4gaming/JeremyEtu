using AngleSharp.Dom;
using Bunit;
using JeremyEtu.Client.Islands.Journey;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;

namespace JeremyEtu.Tests;

/// <summary>Drives the whole Horizons page through its markup and the calls of its engine only.</summary>
public sealed class JourneyIslandTests : BunitContext
{
    private static readonly string[] SettingNames = ["data-text", "data-contrast", "data-palette", "data-subs", "data-jump", "data-motion"];
    private static readonly string[] VolumeChannels = ["master", "music", "sfx", "ambient"];

    private readonly JourneyEngineFake _engine = new();
    private readonly Dictionary<string, string> _references = [with(StringComparer.Ordinal)];

    public JourneyIslandTests()
    {
        Services.AddSingleton(_engine.Runtime);
        _engine.Reply("getSettings", new JourneySettings { PremiseSeen = true });
        _engine.Reply("initialize", JourneyMessages.LaterVisit);
        _engine.Reply("getCollection", JourneyMessages.Collection);
        _engine.Reply("start", true);
        _engine.Reply("startVoyage", true);
    }

    // ------------------------------------------------------------------ loading
    [Fact]
    public void AReturningPlayerLandsOnTheTitleWithTheirLastModeAndLevel()
    {
        _engine.Reply("getSettings", JourneyMessages.Settings with { LastLevel = "les-falaises-roses" });
        var cut = RenderPage();

        Assert.Equal("title", Screen(cut));
        Assert.Contains("Zen · Les falaises roses", Text(cut, ".journey-context"), StringComparison.Ordinal);
        Assert.Equal(["selectLevel(\"les-falaises-roses\")"], _engine.CallsTo("selectLevel"));
        Assert.True(HasFocus(cut, "#journey-wordmark"));
        Assert.Equal(["125", "high", "colorblind", "l", "toggle", "on"], SettingAttributes(cut));
        Assert.Equal("false", cut.Find(".journey").GetAttribute("data-busy"));
    }

    [Fact]
    public void ALockedLastLevelFallsBackToTheFirstOpenOne()
    {
        _engine.Reply("getSettings", new JourneySettings { PremiseSeen = true, LastLevel = "aube-retrouvee" });
        var cut = RenderPage();
        Assert.Equal(["selectLevel(\"aube-des-dunes\")"], _engine.CallsTo("selectLevel"));
        Assert.Equal("Record ici : 8\u202F640 pts · 2\u202F100 m · Argent", Text(cut, ".journey-title-record"));
    }

    [Fact]
    public async Task AFailedEngineShowsAnErrorThatCanBeRetried()
    {
        _engine.Fail("initialize", new JSException("WebGPU absent\n   at x"));
        var cut = RenderPage();
        Assert.Equal("error", Screen(cut));
        Assert.Equal("Chargement impossible : WebGPU absent", Text(cut, "[role=alert]"));
        Assert.True(HasFocus(cut, ".journey-state .journey-start"));

        _engine.Reply("initialize", JourneyMessages.LaterVisit);
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.Equal("title", Screen(cut));
    }

    [Fact]
    public async Task AFailedLevelIsRetriedWithoutReloadingTheEngine()
    {
        _engine.Fail("selectLevel", new JSException("404"));
        var cut = RenderPage();
        Assert.Equal("Voyage indisponible : 404", Text(cut, "[role=alert]"));

        _engine.Reply("selectLevel", null);
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.Equal("title", Screen(cut));
        Assert.Single(_engine.CallsTo("initialize"));
        Assert.Equal(2, _engine.CallsTo("selectLevel").Length);
    }

    [Fact]
    public void AnEmptyLevelListIsReported()
    {
        _engine.Reply("initialize", JourneyMessages.LaterVisit with { Levels = [] });
        Assert.Equal("Aucun voyage disponible pour le moment.", Text(RenderPage(), "[role=alert]"));
    }

    [Fact]
    public void WithoutItsSettingsThePageOpensWithThoseOfAFirstVisit()
    {
        _engine.Fail("getSettings", new JSException("storage"));
        var cut = RenderPage();
        Assert.Equal("title", Screen(cut));
        Assert.Equal(["100", "standard", "standard", "m", "hold", "system"], SettingAttributes(cut));
    }

    [Fact]
    public async Task AnEngineThatNeverAnswersEndsOnTheErrorScreen()
    {
        _engine.Fail("initialize", new TaskCanceledException());
        var cut = RenderPage();
        Assert.Equal("Chargement impossible : le moteur ne répond pas.", Text(cut, "[role=alert]"));

        _engine.Reply("initialize", "pas ce qui est attendu");
        await cut.Find(".journey-state .journey-start").ClickAsync();
        Assert.StartsWith("Chargement impossible", Text(cut, "[role=alert]"), StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ prologue
    [Fact]
    public async Task TheFirstLaunchOpensThePrologueThenChapterOne()
    {
        FirstVisit();
        var cut = RenderPage();

        Assert.Equal("premise", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-premise-title"));
        Assert.Equal(JourneyStory.Premise, cut.FindAll(".journey-premise-text p").Select(p => p.TextContent));
        // The tip and the buttons share one place, so a press that skips the text cannot move the button under it.
        Assert.Equal(2, cut.FindAll(".journey-story-end > .journey-menu-actions, .journey-story-end > .journey-skip-tip").Count);

        await cut.Find(".journey-premise").KeyDownAsync(new KeyboardEventArgs { Key = "Tab" });
        Assert.DoesNotContain("is-skipped", cut.Find(".journey-premise").ClassName, StringComparison.Ordinal);
        await cut.Find(".journey-premise").KeyDownAsync(new KeyboardEventArgs { Key = " " });
        await cut.Find(".journey-premise").KeyUpAsync(new KeyboardEventArgs { Key = " " });
        Assert.Contains("is-skipped", cut.Find(".journey-premise").ClassName, StringComparison.Ordinal);
        Assert.True(HasFocus(cut, ".journey-premise .journey-start"));

        await cut.Find(".journey-premise .journey-start").ClickAsync();
        Assert.Equal("play", Screen(cut));
        Assert.Equal(["applySettings({\"premiseSeen\":true})", "startVoyage(\"ch1\",\"Voyageur\")", "applySettings({\"lastMode\":\"voyage\",\"lastChapter\":\"ch1\"})"],
            _engine.Calls[3..]);
        Assert.True(HasFocus(cut, ".journey-stage"));
    }

    [Fact]
    public async Task EscapeLeavesThePrologueWhichComesBackBeforeChapterOne()
    {
        FirstVisit();
        var cut = RenderPage();
        await EscapeAsync(cut);
        Assert.Equal("title", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-wordmark"));
        Assert.Contains("Voyage · chapitre I — Le départ", Text(cut, ".journey-context"), StringComparison.Ordinal);

        await ButtonAsync(cut, "Commencer le voyage");
        Assert.Equal("premise", Screen(cut));
        Assert.Empty(_engine.CallsTo("startVoyage"));
    }

    [Fact]
    public async Task AVoyageThatCannotLeaveThePrologueExplainsItAmongTheChapters()
    {
        FirstVisit();
        _engine.Fail("startVoyage", new JSException("réseau"));
        var cut = RenderPage();
        await cut.Find(".journey-premise .journey-start").ClickAsync();
        Assert.Equal("modes", Screen(cut));
        Assert.Equal("voyage", SelectedMode(cut));
        Assert.Equal("Le voyage n’a pas pu partir : réseau", Text(cut, "[role=alert]"));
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

        foreach (var (key, mode) in new[] { ("ArrowRight", "zen"), ("ArrowRight", "voyage"), ("ArrowLeft", "zen"), ("ArrowUp", "libre"), ("ArrowDown", "zen") })
        {
            await cut.Find(".journey-modes").KeyDownAsync(new KeyboardEventArgs { Key = key });
            Assert.Equal(mode, SelectedMode(cut));
            Assert.True(HasFocus(cut, $"[data-mode={mode}]"));
        }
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
        Assert.Contains("Verrouillé · Chapitre II, ou", cut.FindAll(".journey-level")[2].TextContent, StringComparison.Ordinal);
        await cut.FindAll(".journey-level")[2].ClickAsync();
        Assert.Single(_engine.CallsTo("selectLevel"));

        await cut.FindAll(".journey-level")[1].ClickAsync();
        Assert.Equal("selectLevel(\"les-falaises-roses\")", _engine.CallsTo("selectLevel")[^1]);
        Assert.Equal("true", cut.FindAll(".journey-level")[1].GetAttribute("aria-pressed"));
        Assert.Contains("--journey-accent:#ffd4ba", cut.Find(".journey").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("difficulté 2 sur 5", cut.FindAll(".journey-level")[1].TextContent, StringComparison.Ordinal);
        // No record there yet.
        Assert.Empty(cut.FindAll(".journey-challenge-record"));

        await ButtonAsync(cut, "Partir en Libre");
        Assert.Equal(["start(\"libre\",\"Voyageur\",null)"], _engine.CallsTo("start"));
        Assert.Equal(["applySettings({\"lastMode\":\"libre\",\"lastLevel\":\"les-falaises-roses\"})"], _engine.CallsTo("applySettings"));
    }

    [Fact]
    public async Task ARecordCanBeChallengedOnItsOwnTerrain()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await ButtonAsync(cut, "Défier mon record · 8\u202F640 pts · fantôme");
        Assert.Equal("play", Screen(cut));
        Assert.Equal(["start(\"libre\",\"Voyageur\",991)"], _engine.CallsTo("start"));
    }

    [Fact]
    public async Task ChaptersPreviewTheirLandscapeAndStartTheVoyage()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await cut.Find("[data-mode=voyage]").ClickAsync();
        Assert.Contains("Termine le chapitre II pour ouvrir ce chemin.", cut.FindAll(".journey-chapter")[2].TextContent, StringComparison.Ordinal);
        await cut.FindAll(".journey-chapter")[2].ClickAsync();
        Assert.Single(_engine.CallsTo("selectLevel"));

        await cut.FindAll(".journey-chapter")[1].ClickAsync();
        Assert.Equal("selectLevel(\"les-falaises-roses\")", _engine.CallsTo("selectLevel")[^1]);
        await ButtonAsync(cut, "Partir · chapitre II");
        Assert.Equal(["startVoyage(\"ch2\",\"Voyageur\")"], _engine.CallsTo("startVoyage"));
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task LibreFindsItsOwnLandscapeAgainAfterThePreviewOfAChapter()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Choisir un mode");
        await cut.Find("[data-mode=voyage]").ClickAsync();
        await cut.FindAll(".journey-chapter")[1].ClickAsync();
        await cut.Find("[data-mode=libre]").ClickAsync();
        await ButtonAsync(cut, "Partir en Libre");
        Assert.Equal(["selectLevel(\"aube-des-dunes\")", "start(\"libre\",\"Voyageur\",null)"], _engine.Calls[^3..^1]);
    }

    [Theory]
    [InlineData("réseau", "Le voyage n’a pas pu partir : réseau")]
    [InlineData(null, "Le voyage n’a pas pu partir. Réessaie dans un instant.")]
    public async Task AVoyageThatCannotStartLeavesANoteAndTheOtherModes(string? failure, string note)
    {
        if (failure is null) _engine.Reply("startVoyage", false);
        else _engine.Fail("startVoyage", new JSException(failure));
        _engine.Reply("getSettings", new JourneySettings { PremiseSeen = true, LastMode = JourneyMode.Voyage });
        var cut = RenderPage();
        await ButtonAsync(cut, "Continuer le voyage");
        Assert.Equal("title", Screen(cut));
        Assert.Equal(note, Text(cut, "[role=alert]"));

        // Nobody knows which landscape is there now: the one of Libre is asked for again.
        await ButtonAsync(cut, "Choisir un mode");
        await cut.Find("[data-mode=libre]").ClickAsync();
        Assert.Empty(cut.FindAll("[role=alert]"));
        await ButtonAsync(cut, "Partir en Libre");
        Assert.Equal(2, _engine.CallsTo("selectLevel").Length);
        Assert.Equal("play", Screen(cut));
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
        await cut.InvokeAsync(cut.Instance.OnTitleHold);
        Assert.Equal("modes", Screen(cut));
        await EscapeAsync(cut);
        await cut.InvokeAsync(cut.Instance.OnTitleHold);
        Assert.Equal("play", Screen(cut));
    }

    // ------------------------------------------------------------------ pause
    [Fact]
    public async Task PausingShowsTheRunAndResumingReturnsTheFocusToTheScene()
    {
        var cut = await StartRunAsync();
        await cut.Find(".journey-pause").ClickAsync();
        Assert.Single(_engine.CallsTo("togglePause"));
        await PauseAsync(cut, JourneyMessages.Run("pause-libre"));
        Assert.True(HasFocus(cut, ".journey-pause-card .journey-start"));
        Assert.Empty(cut.FindAll(".journey-pause"));
        Assert.Equal("1\u202F234 m parcourus · 4\u202F200 points (+120 en jeu ×3) · défis 1/3 · 1\u00A0voyageur en\u00A0route.", Text(cut, "#journey-pause-summary"));

        await ButtonAsync(cut, "Réglages");
        Assert.NotEmpty(cut.FindAll("#journey-pause-settings"));

        await ButtonAsync(cut, "Reprendre le voyage");
        Assert.Equal(2, _engine.CallsTo("togglePause").Length);
        await cut.InvokeAsync(() => cut.Instance.SetPaused(false));
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        Assert.True(HasFocus(cut, ".journey-stage"));

        // The settings were left open: the next pause starts on its summary.
        await PauseAsync(cut, JourneyMessages.Run("pause-libre"));
        Assert.Empty(cut.FindAll("#journey-pause-settings"));
    }

    [Fact]
    public async Task PhotoModeHidesThePauseDialogAndGivesItBack()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, JourneyMessages.Run("pause-libre"));
        await ButtonAsync(cut, "Mode photo");
        Assert.Single(_engine.CallsTo("enterPhoto"));
        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(true));
        Assert.Empty(cut.FindAll(".journey-pause-card"));

        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(false));
        Assert.True(HasFocus(cut, "[aria-keyshortcuts=P]"));

        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(true));
        await cut.InvokeAsync(() => cut.Instance.SetPaused(false));
        Assert.Empty(cut.FindAll(".journey-pause-card"));
        Assert.True(HasFocus(cut, ".journey-stage"));

        await PauseAsync(cut, JourneyMessages.Run("pause-libre"));
        Assert.True(HasFocus(cut, ".journey-pause-card .journey-start"));
    }

    [Theory]
    [InlineData(JourneyMode.Zen, "end-zen", "Le vent attend. Rien ne presse · 1\u00A0voyageur en\u00A0route.")]
    [InlineData(JourneyMode.Voyage, "pause-voyage", "Chapitre II · Le vent · souvenirs 1/3 · 40 éclats de lumière · 1\u00A0voyageur en\u00A0route.")]
    public async Task ThePauseSummaryFollowsTheMode(JourneyMode mode, string message, string text)
    {
        var cut = await StartRunAsync(mode);
        await PauseAsync(cut, JourneyMessages.Run(message) with { End = null });
        Assert.Equal(text, Text(cut, "#journey-pause-summary"));
    }

    [Fact]
    public async Task EndingTheRunFromThePauseOpensTheResults()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, JourneyMessages.Run("pause-libre"));
        await ButtonAsync(cut, "Terminer la course");
        Assert.Single(_engine.CallsTo("endRun"));
        await SummaryAsync(cut, "end-libre-first");
        Assert.Equal("results", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-results"));
    }

    // ------------------------------------------------------------------ results
    [Fact]
    public async Task AFirstRunOfLibreHasNothingToBeat()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, "end-libre-first");
        Assert.Equal("Encore un horizon.", Text(cut, "#journey-results-title"));
        Assert.Equal("Course terminée : 900 mètres en 0:58, 1\u202F450 points, 0 défi sur 3.", Text(cut, ".journey-results [role=status]"));
        Assert.Equal("Premier record", Text(cut, ".journey-results-badges"));
        Assert.Contains("Survis 5 min 0:00/5:00", Text(cut, ".journey-results-challenges"), StringComparison.Ordinal);
        Assert.Contains("Réussis un double salto à faire", Text(cut, ".journey-results-challenges"), StringComparison.Ordinal);
        Assert.Empty(cut.FindAll(".journey-rewards"));

        await ButtonAsync(cut, "Encore une");
        Assert.Equal("start(\"libre\",\"Voyageur\",null)", _engine.CallsTo("start")[^1]);
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task LibreResultsDetailRecordsMedalChallengesAndRewards()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, "end-libre");

        Assert.Equal("results", Screen(cut));
        Assert.Equal("La tempête t’a rattrapée.", Text(cut, "#journey-results-title"));
        Assert.Equal("La tempête t’a rattrapée. Course terminée : 2\u202F100 mètres en 2:11, 8\u202F640 points, 2 défis sur 3, médaille Argent (nouvelle), nouveau record de points, plus 7\u202F190, "
            + "meilleure figure Double salto arrière, 2 flows, 4 passages au ras, nouveau record de distance, niveau 3 atteint, 1 mission réussie.", Text(cut, ".journey-results [role=status]"));
        Assert.Contains("×4", Text(cut, ".journey-results-stats"), StringComparison.Ordinal);
        Assert.Contains("final ×3 · +360", Text(cut, ".journey-results-stats"), StringComparison.Ordinal);
        Assert.Contains("encore 41\u202F360", Text(cut, ".journey-medal-next"), StringComparison.Ordinal);
        Assert.Equal(["complete", "complete", "remaining"], cut.FindAll(".journey-results-challenges li").Select(li => li.ClassName));
        foreach (var reward in new[] { "Mission réussie · « Réussir 3 figures propres »", "Succès · Premier envol", "Débloqué · Cèdre clair", "Paysage ouvert · Les falaises roses" })
        {
            Assert.Contains(reward, Text(cut, ".journey-rewards"), StringComparison.Ordinal);
        }
        Assert.Contains("Expérience · +515 XP", Text(cut, ".journey-details summary"), StringComparison.Ordinal);
        Assert.Contains("Niveau 3 atteint", Text(cut, ".journey-levelup"), StringComparison.Ordinal);

        await ButtonAsync(cut, "Rejouer la graine · avec ton fantôme");
        Assert.Equal("start(\"libre\",\"Voyageur\",991)", _engine.CallsTo("start")[^1]);
    }

    [Fact]
    public async Task ZenResultsShowNoScore()
    {
        var cut = await StartRunAsync(JourneyMode.Zen);
        await SummaryAsync(cut, "end-zen");
        Assert.Equal("Le vent t’a porté 800 m.", Text(cut, "#journey-results-title"));
        Assert.Empty(cut.FindAll(".journey-results-hero, .journey-rewards, .journey-details"));
        await ButtonAsync(cut, "Changer de mode");
        Assert.Equal("modes", Screen(cut));
    }

    [Fact]
    public async Task AVoyageHaltListsTheChaptersAndResumesWhereItStopped()
    {
        var cut = await StartRunAsync(JourneyMode.Voyage);
        await SummaryAsync(cut, "end-voyage-halt");
        Assert.Equal("Halte · chapitre II, Le vent", Text(cut, "#journey-results-title"));
        Assert.Equal("Halte du voyage au chapitre II, Le vent : 1 chapitre achevé, 3 souvenirs, 40 éclats de lumière.", Text(cut, ".journey-results [role=status]"));
        Assert.Contains("Le premier feu répond.", Text(cut, ".journey-arrivals"), StringComparison.Ordinal);
        Assert.EndsWith("souvenirs 2/3 · 2:10", Text(cut, ".journey-arrivals"), StringComparison.Ordinal);

        // Only the sources that gave some.
        Assert.Equal(["Distance+76", "Chapitre+250", "Souvenirs+90", "Succès+50", "Total+466 XP"], cut.FindAll(".is-xp div").Select(row => row.TextContent));

        await cut.Find(".journey-results").KeyDownAsync(new KeyboardEventArgs { Key = " ", Code = "Space" });
        await cut.Find(".journey-results").KeyUpAsync(new KeyboardEventArgs { Key = " ", Code = "Space" });
        Assert.True(HasFocus(cut, ".journey-results .journey-start"));
        await ButtonAsync(cut, "Reprendre · chapitre II");
        Assert.Equal("startVoyage(\"ch2\",\"Voyageur\")", _engine.CallsTo("startVoyage")[^1]);
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task ASummaryThatComesAfterTheEndChangesNothing()
    {
        var cut = await StartRunAsync();
        await SummaryAsync(cut, "end-libre");
        await SummaryAsync(cut, "end-libre-first");
        Assert.Equal("La tempête t’a rattrapée.", Text(cut, "#journey-results-title"));
    }

    // ------------------------------------------------------------------ ending
    [Fact]
    public async Task ReachingTheLastChapterPlaysTheEndingThenReturnsToTheTitle()
    {
        var cut = await StartRunAsync(JourneyMode.Voyage);
        await SummaryAsync(cut, "end-voyage-arrival");
        Assert.Equal("ending", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-ending"));
        Assert.Equal("Il y aura d’autres horizons.", Text(cut, "#journey-ending-title"));
        Assert.StartsWith("La caravane traverse", Text(cut, ".journey-epilogue"), StringComparison.Ordinal);
        Assert.Equal(["Souvenirs15/15", "Lumière88", "Expérience+1\u202F790"], cut.FindAll(".journey-ending .journey-score div").Select(div => div.TextContent));

        await cut.Find(".journey-ending").KeyDownAsync(new KeyboardEventArgs { Key = "a" });
        await cut.Find(".journey-ending").KeyUpAsync(new KeyboardEventArgs { Key = "a" });
        Assert.True(HasFocus(cut, ".journey-ending .journey-start"));
        Assert.Contains("is-skipped", cut.Find(".journey-ending").ClassName, StringComparison.Ordinal);

        await ButtonAsync(cut, "Continuer");
        Assert.Equal("title", Screen(cut));
        Assert.Equal("Voyage accompli", Text(cut, ".journey-context"));
        await ButtonAsync(cut, "Rejouer · chapitre I");
        Assert.Equal("startVoyage(\"ch1\",\"Voyageur\")", _engine.CallsTo("startVoyage")[^1]);
    }

    // ------------------------------------------------------------------ missions, collection
    [Fact]
    public async Task MissionsAreSwappedThenShownAgain()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Missions");
        Assert.True(HasFocus(cut, "#journey-missions-title"));
        _engine.Reply("getProgress", JourneyMessages.LaterVisit.Progress with { Missions = JourneyMessages.FirstVisit.Progress.Missions });
        await ButtonAsync(cut, "Changer");
        Assert.Equal(["swapMission(\"M30\")", "getProgress()"], _engine.Calls[^2..]);
        Assert.Contains("Prendre le passage haut 2 fois", Text(cut, ".journey-mission"), StringComparison.Ordinal);

        await ButtonAsync(cut, "Succès 6 / 29");
        Assert.Equal("collection", Screen(cut));
        Assert.NotEmpty(cut.FindAll("#journey-panel-achievements"));
    }

    [Fact]
    public async Task CollectionTabsFollowTheKeyboard()
    {
        var cut = RenderPage();
        await ButtonAsync(cut, "Collection");
        Assert.True(HasFocus(cut, "#journey-collection-title"));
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
    public async Task AnItemIsEquippedOnceThenNoLongerNew()
    {
        var cut = RenderPage();
        Assert.Equal("4 nouveaux", Text(cut, ".journey-new"));
        await ButtonAsync(cut, "Collection");
        // The first one is worn already.
        await cut.FindAll(".journey-tile button")[0].ClickAsync();
        Assert.Empty(_engine.CallsTo("equipCosmetic"));

        _engine.Reply("getProgress", JourneyMessages.LaterVisit.Progress with { Unseen = 3 });
        await cut.FindAll(".journey-tile button")[1].ClickAsync();
        Assert.Equal(["equipCosmetic(\"S1\")", "getCollection()", "getProgress()"], _engine.Calls[^3..]);
        await ButtonAsync(cut, "Retour");
        Assert.Equal("3 nouveaux", Text(cut, ".journey-new"));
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
        Assert.Equal(["start(\"libre\",\"Nova\",null)"], _engine.CallsTo("start"));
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
    public async Task LeavingThePageReleasesTheEngineAndIgnoresLateCalls()
    {
        var page = RenderPage().Instance;
        await page.DisposeAsync();
        Assert.Single(_engine.CallsTo("dispose"));
        Assert.True(_engine.Disposed);
        await page.SetPaused(true);
        await page.OnPhotoMode(true);
        await page.OnTitleHold();
        await page.OnRunSummary(JourneyMessages.Run("end-libre"));
        Assert.Empty(_engine.CallsTo("start"));
    }

    [Fact]
    public async Task LeavingDuringTheDownloadReleasesTheEngineWithoutStoppingAnotherVisit()
    {
        var download = _engine.HoldImport();
        var page = Render<JourneyIsland>().Instance;
        await page.DisposeAsync();
        download.SetResult();
        await Task.Yield();
        SpinWait.SpinUntil(() => _engine.Disposed, TimeSpan.FromSeconds(5));
        Assert.True(_engine.Disposed);
        Assert.Empty(_engine.Calls);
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

    private void FirstVisit()
    {
        _engine.Reply("getSettings", new JourneySettings());
        _engine.Reply("initialize", JourneyMessages.FirstVisit);
    }

    private async Task<IRenderedComponent<JourneyIsland>> StartRunAsync(JourneyMode mode = JourneyMode.Libre)
    {
        _engine.Reply("getSettings", new JourneySettings { PremiseSeen = true, LastMode = mode });
        var cut = RenderPage();
        await cut.Find(".journey-start").ClickAsync().ConfigureAwait(true);
        Assert.Equal("play", Screen(cut));
        return cut;
    }

    /// <summary>In the order of the engine: the summary, then the pause.</summary>
    private static async Task PauseAsync(IRenderedComponent<JourneyIsland> cut, JourneyRunSummary summary)
    {
        await cut.InvokeAsync(() => cut.Instance.OnRunSummary(summary)).ConfigureAwait(true);
        await cut.InvokeAsync(() => cut.Instance.SetPaused(true)).ConfigureAwait(true);
    }

    private static Task SummaryAsync(IRenderedComponent<JourneyIsland> cut, string message) =>
        cut.InvokeAsync(() => cut.Instance.OnRunSummary(JourneyMessages.Run(message)));

    private static Task ButtonAsync(IRenderedComponent<JourneyIsland> cut, string label) =>
        cut.FindAll("button").First(b => b.TextContent.Trim().StartsWith(label, StringComparison.Ordinal)).ClickAsync();

    private static Task EscapeAsync(IRenderedComponent<JourneyIsland> cut) =>
        cut.Find(".journey-menu").KeyDownAsync(new KeyboardEventArgs { Key = "Escape" });

    private static string? Screen(IRenderedComponent<JourneyIsland> cut) => cut.Find(".journey").GetAttribute("data-screen");

    private static IEnumerable<string?> SettingAttributes(IRenderedComponent<JourneyIsland> cut) => SettingNames.Select(cut.Find(".journey").GetAttribute);

    private static string? SelectedMode(IRenderedComponent<JourneyIsland> cut) => cut.Find("[role=radio][aria-checked=true]").GetAttribute("data-mode");

    private static string Text(IRenderedComponent<JourneyIsland> cut, string selector) => cut.Find(selector).TextContent.Trim();

    private IRenderedComponent<JourneyIsland> RenderPage()
    {
        var cut = Render<JourneyIsland>();
        Track(cut);
        cut.OnMarkupUpdated += (_, _) => Track(cut);
        return cut;
    }

    // bUnit only prints an element reference in the render that creates it: remember which element it was.
    private void Track(IRenderedComponent<JourneyIsland> cut)
    {
        foreach (var element in cut.FindAll("[tabindex], button"))
        {
            if (element.Attributes.FirstOrDefault(a => a.Name.EndsWith("elementreference", StringComparison.OrdinalIgnoreCase)) is { Value.Length: > 0 } reference)
                _references[reference.Value] = Describe(element);
        }
    }

    private bool HasFocus(IRenderedComponent<JourneyIsland> cut, string selector) =>
        selector == ".journey-stage"
            ? _engine.FocusedElement == _engine.Stage
            : _references.GetValueOrDefault(_engine.FocusedElement ?? "") == Describe(cut.Find(selector));

    private static string Describe(IElement element) =>
        string.Join('|', element.TagName, element.Id, element.ClassName?.Split(' ')[0], element.GetAttribute("data-mode"), element.GetAttribute("aria-keyshortcuts"));
}
