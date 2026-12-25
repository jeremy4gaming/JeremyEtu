using AngleSharp.Dom;
using Bunit;
using JeremyEtu.Client.Islands.Journey;
using JeremyEtu.Client.Islands.Journey.Models;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;

namespace JeremyEtu.Tests;

/// <summary>Drives the whole Horizons page through its markup and the calls of its engine only.</summary>
public sealed class JourneyIslandTests : BunitContext
{
    private static readonly string[] SettingNames = ["data-text", "data-contrast", "data-palette", "data-subs", "data-motion"];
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
    public async Task AReturningPlayerFindsTheirSettingsThenTheirLastModeAndPlace()
    {
        _engine.Reply("getSettings", JourneyMessages.Settings with { LastLevel = "les-falaises-roses" });
        var (download, start) = (_engine.Hold("import"), _engine.Hold("initialize"));
        var cut = RenderPage();
        Assert.Equal(("title", "Un instant…"), (Screen(cut), Text(cut, ".journey-start:disabled")));
        Assert.True(HasFocus(cut, "#journey-wordmark"));

        download.SetResult();
        await cut.InvokeAsync(() => { });
        Assert.Equal(["125", "high", "colorblind", "l", "on"], SettingNames.Select(cut.Find(".journey").GetAttribute));

        start.SetResult();
        await cut.InvokeAsync(() => { });
        Assert.Equal("Zen", Mode(cut));
        Assert.Equal("Paysage 2 sur 5 Les falaises roses Les vents dessinent des chemins entre les roches.", Text(cut, ".journey-place"));
        Assert.Equal(["selectLevel(\"les-falaises-roses\")"], _engine.CallsTo("selectLevel"));
        Assert.Contains("--journey-accent:#ffd4ba", cut.Find(".journey").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Equal(("false", "Partir"), (cut.Find(".journey").GetAttribute("data-busy"), Text(cut, ".journey-start:enabled")));
    }

    [Fact]
    public void ALastPlaceThatIsLockedGivesWayToTheFirstOne()
    {
        _engine.Reply("getSettings", new JourneySettings { PremiseSeen = true, LastLevel = "aube-retrouvee" });
        Assert.Equal("Paysage 1 sur 5 L’aube des dunes Record : 8 640 points · Argent", Text(RenderPage(), ".journey-place"));
    }

    [Fact]
    public void WithoutItsSettingsThePageOpensWithThoseOfAFirstVisit()
    {
        _engine.Fail("getSettings", new JSException("storage"));
        var cut = RenderPage();
        Assert.Equal("L’aube des dunes", Text(cut, ".journey-place h2"));
        Assert.Equal(["100", "standard", "standard", "m", "system"], SettingNames.Select(cut.Find(".journey").GetAttribute));
    }

    [Fact]
    public async Task AnEngineThatFailsIsStartedAgainByTheSameButton()
    {
        _engine.Fail("initialize", new JSException("WebGPU absent\n   at x"));
        var cut = RenderPage();
        Assert.Equal("Le jeu n’a pas pu démarrer : WebGPU absent", Text(cut, "[role=alert]"));
        Assert.Equal("true", cut.Find(".journey").GetAttribute("data-busy"));

        _engine.Fail("initialize", new TaskCanceledException());
        await ClickAsync(cut, "Réessayer");
        Assert.Equal("Le jeu n’a pas pu démarrer : le moteur ne répond pas.", Text(cut, "[role=alert]"));

        _engine.Reply("initialize", "pas ce qui est attendu");
        await ClickAsync(cut, "Réessayer");
        Assert.StartsWith("Le jeu n’a pas pu démarrer : ", Text(cut, "[role=alert]"), StringComparison.Ordinal);

        _engine.Reply("initialize", JourneyMessages.LaterVisit);
        await ClickAsync(cut, "Réessayer");
        Assert.Empty(cut.FindAll("[role=alert]"));
        Assert.Equal("Partir", Text(cut, ".journey-start:enabled"));
    }

    [Fact]
    public async Task AGameThatCannotBeDownloadedIsDownloadedAgainByTheSameButton()
    {
        _engine.Hold("import").SetException(new JSException("Failed to fetch dynamically imported module: https://…/dist/journey.js"));
        var cut = RenderPage();
        Assert.Equal("Le jeu n’a pas pu se charger : vérifie ta connexion.", Text(cut, "[role=alert]"));
        await ClickAsync(cut, "Réessayer");
        Assert.Equal("Partir", Text(cut, ".journey-start:enabled"));
    }

    [Fact]
    public async Task ALandscapeThatFailsIsAskedForAgainWhenLeaving()
    {
        _engine.Fail("selectLevel", new JSException("404"));
        var cut = RenderPage();
        Assert.Equal("Ce paysage n’a pas pu se charger : 404", Text(cut, "[role=alert]"));

        _engine.Reply("selectLevel", null);
        await ClickAsync(cut, "Réessayer");
        Assert.Equal("play", Screen(cut));
        Assert.Single(_engine.CallsTo("initialize"));
        Assert.Equal(2, _engine.CallsTo("selectLevel").Length);
    }

    [Fact]
    public async Task AnAnswerForAPlaceLeftInTheMeantimeChangesNothing()
    {
        _engine.Fail("selectLevel", new JSException("404"));
        var first = _engine.Hold("selectLevel");
        var cut = RenderPage();
        Assert.Equal("Partir", Text(cut, ".journey-start:enabled"));
        _engine.Reply("selectLevel", null);
        await KeyAsync(cut, "ArrowRight");

        first.SetException(new JSException("404"));
        await cut.InvokeAsync(() => { });
        Assert.Empty(cut.FindAll("[role=alert]"));
        Assert.Equal("Les falaises roses", Text(cut, ".journey-place h2"));
    }

    // ------------------------------------------------------------------ title
    [Fact]
    public async Task TheArrowsGoAroundThePlacesAndShowThoseThatAreLocked()
    {
        var cut = RenderPage();
        List<string> names = [];
        for (var step = 0; step < 5; step++)
        {
            names.Add(Text(cut, ".journey-place h2"));
            await KeyAsync(cut, "ArrowRight");
        }
        Assert.Equal(["L’aube des dunes", "Les falaises roses", "Les jardins du ciel", "Les arches de lune", "L’aube retrouvée"], names);
        Assert.Equal("L’aube des dunes", Text(cut, ".journey-place h2"));

        await KeyAsync(cut, "ArrowLeft");
        Assert.Equal("Verrouillé : Au bout du Voyage.", Text(cut, ".journey-lock"));
        Assert.Equal("Verrouillé", Text(cut, ".journey-start:disabled"));
        Assert.Equal("true", cut.Find(".journey").GetAttribute("data-busy"));
        await cut.InvokeAsync(cut.Instance.OnTitleHold);
        Assert.Empty(_engine.CallsTo("start"));
    }

    [Fact]
    public async Task EachModeKeepsItsPlace()
    {
        var cut = RenderPage();
        await KeyAsync(cut, "ArrowUp");
        Assert.Equal("Voyage", Mode(cut));
        Assert.Equal("Chapitre II sur V · jour Le vent Souvenirs 1/3", Text(cut, ".journey-place"));
        await KeyAsync(cut, "ArrowRight");
        Assert.Equal("Verrouillé : Termine le chapitre II pour ouvrir ce chemin.", Text(cut, ".journey-lock"));

        await KeyAsync(cut, "ArrowDown");
        Assert.Equal(("Libre", "L’aube des dunes"), (Mode(cut), Text(cut, ".journey-place h2")));
        await KeyAsync(cut, "ArrowDown");
        Assert.Equal(("Zen", "L’aube des dunes"), (Mode(cut), Text(cut, ".journey-place h2")));
        await KeyAsync(cut, "ArrowDown");
        Assert.Equal(("Voyage", "Les sources"), (Mode(cut), Text(cut, ".journey-place h2")));
        Assert.Equal(["aube-des-dunes", "les-falaises-roses", "jardins-du-ciel", "aube-des-dunes", "jardins-du-ciel"],
            _engine.CallsTo("selectLevel").Select(call => call.Split('"')[1]));
    }

    [Fact]
    public async Task ARecordIsChallengedOnItsOwnTerrain()
    {
        var cut = RenderPage();
        await ClickAsync(cut, "Défier mon record");
        Assert.Equal(["start(\"libre\",\"Voyageur\",991)"], _engine.CallsTo("start"));
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task ARunIsRememberedOnlyWhenItIsNotLikeTheLastOne()
    {
        var cut = await StartRunAsync();
        Assert.Equal(["start(\"libre\",\"Voyageur\",null)"], _engine.CallsTo("start"));
        Assert.Equal(["applySettings({\"lastMode\":\"libre\",\"lastLevel\":\"aube-des-dunes\"})"], _engine.CallsTo("applySettings"));
        Assert.True(HasFocus(cut, ".journey-stage"));

        await SendAsync(cut, "end-libre");
        await KeyAsync(cut, "Space");
        Assert.Equal(2, _engine.CallsTo("start").Length);
        Assert.Single(_engine.CallsTo("applySettings"));
    }

    [Theory]
    [InlineData(null, "Impossible de partir : le paysage n’est pas prêt.")]
    [InlineData("audio", "Impossible de partir : audio")]
    public async Task ARunThatCannotStartSaysWhyAndCanBeTriedAgain(string? failure, string error)
    {
        if (failure is null) _engine.Reply("start", false);
        else _engine.Fail("start", new JSException(failure));
        var cut = RenderPage();
        await KeyAsync(cut, "Enter");
        Assert.Equal(("title", error), (Screen(cut), Text(cut, "[role=alert]")));

        _engine.Reply("start", true);
        await ClickAsync(cut, "Réessayer");
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task HoldingTheLandscapeLeavesFromTheTitleOnly()
    {
        FirstVisit();
        var cut = RenderPage();
        await cut.InvokeAsync(cut.Instance.OnTitleHold);
        Assert.Equal("premise", Screen(cut));
        await cut.InvokeAsync(cut.Instance.OnTitleHold);
        Assert.Empty(_engine.CallsTo("startVoyage"));
    }

    // ------------------------------------------------------------------ prologue
    [Fact]
    public async Task TheFirstDepartureGoesThroughThePrologueOnce()
    {
        FirstVisit();
        var cut = RenderPage();
        Assert.Equal(("Voyage", "Le départ"), (Mode(cut), Text(cut, ".journey-place h2")));

        await KeyAsync(cut, "Enter");
        Assert.Equal("premise", Screen(cut));
        Assert.True(HasFocus(cut, "#journey-premise-title"));
        Assert.Equal(JourneyStory.Premise, cut.FindAll(".journey-premise p").Select(line => line.TextContent));

        await KeyAsync(cut, "Escape");
        Assert.Equal("title", Screen(cut));
        await KeyAsync(cut, "Enter");
        await KeyAsync(cut, "Space");
        Assert.Equal("play", Screen(cut));
        Assert.Equal(["applySettings({\"premiseSeen\":true})", "startVoyage(\"ch1\",\"Voyageur\")", "applySettings({\"lastMode\":\"voyage\",\"lastChapter\":\"ch1\"})"],
            _engine.Calls[3..]);

        await SendAsync(cut, "end-voyage-halt");
        await KeyAsync(cut, "Escape");
        await KeyAsync(cut, "Enter");
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task AVoyageThatCannotLeaveThePrologueSaysItOnTheTitle()
    {
        FirstVisit();
        _engine.Fail("startVoyage", new JSException("réseau"));
        var cut = RenderPage();
        await KeyAsync(cut, "Enter");
        await KeyAsync(cut, "Enter");
        Assert.Equal(("title", "Impossible de partir : réseau"), (Screen(cut), Text(cut, "[role=alert]")));

        // Nobody knows which landscape is there now: the one of the menu is asked for again.
        await KeyAsync(cut, "ArrowDown");
        Assert.Empty(cut.FindAll("[role=alert]"));
        Assert.Equal(2, _engine.CallsTo("selectLevel").Length);
    }

    // ------------------------------------------------------------------ pause
    [Fact]
    public async Task ThePauseTakesTheFocusAndGivesItBackToTheScene()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, "pause-libre");
        Assert.True(HasFocus(cut, ".journey-pause"));
        Assert.Equal("4 200 points · 1 234 m · +120 ×3 en jeu", Text(cut, ".journey-pause p"));
        Assert.Equal(["Réussis 3 saltos réussi", "Entre 2 fois en Flow 1/2", "Franchis 3 ravins 1/3"], cut.FindAll(".journey-goals li").Select(goal => goal.Words));
        // Alone on the road, nobody has to be counted.
        Assert.Empty(cut.FindAll(".journey-online"));

        await KeyAsync(cut, "Escape");
        await KeyAsync(cut, "R");
        Assert.Equal(["togglePause()", "restart()"], _engine.Calls[^2..]);
        await cut.InvokeAsync(() => cut.Instance.SetPaused(false));
        Assert.Empty(cut.FindAll(".journey-pause"));
        Assert.True(HasFocus(cut, ".journey-stage"));
    }

    [Theory]
    [InlineData(JourneyMode.Zen, "end-zen", "800 m, sans se presser")]
    [InlineData(JourneyMode.Voyage, "pause-voyage", "Chapitre II, Le vent · souvenirs 1/3")]
    public async Task ThePauseTellsWhereTheRunIs(JourneyMode mode, string message, string situation)
    {
        var cut = await StartRunAsync(mode);
        await PauseAsync(cut, JourneyMessages.Run(message) with { End = null, Online = 3 });
        Assert.Equal(situation, Text(cut, ".journey-pause p"));
        Assert.Equal("3 voyageurs en route", Text(cut, ".journey-online"));
        Assert.Empty(cut.FindAll("[aria-keyshortcuts=R]"));
    }

    [Fact]
    public async Task ThePhotoModeHidesThePauseAndGivesItBack()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, "pause-libre");
        await KeyAsync(cut, "P");
        Assert.Single(_engine.CallsTo("enterPhoto"));
        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(true));
        Assert.Empty(cut.FindAll(".journey-pause"));

        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(false));
        Assert.True(HasFocus(cut, ".journey-pause"));

        // The run can go on without going back to the pause: the next one is there.
        await cut.InvokeAsync(() => cut.Instance.OnPhotoMode(true));
        await cut.InvokeAsync(() => cut.Instance.SetPaused(false));
        await PauseAsync(cut, "pause-libre");
        Assert.Single(cut.FindAll(".journey-pause"));
    }

    // ------------------------------------------------------------------ results
    [Fact]
    public async Task AFirstRunOfLibreHasNothingToBeat()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, "pause-libre");
        await ClickAsync(cut, "Terminer");
        Assert.Single(_engine.CallsTo("endRun"));
        await SendAsync(cut, "end-libre-first");

        Assert.Equal("results", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-results"));
        Assert.Equal("Fin de la course", Text(cut, "h1"));
        Assert.Equal("1 450 points Premier record", Text(cut, "#journey-outcome"));
        Assert.Equal(["Distance 900 m", "Temps 0:58", "Éclats 6"], Facts(cut));
        Assert.Equal("Prochaine médaille : Bronze, dans 550 points", Text(cut, ".journey-next p"));
        Assert.Empty(cut.FindAll(".journey-gains"));
    }

    [Fact]
    public async Task ARecordOfLibreShowsWhatItBeatAndWhatItGave()
    {
        var cut = await StartRunAsync();
        await SendAsync(cut, "end-libre");

        Assert.Equal("Libre · L’aube des dunes", Text(cut, ".journey-results .journey-overline"));
        Assert.Equal("La tempête te rattrape", Text(cut, "h1"));
        Assert.Equal("8 640 points Argent Nouveau record, +7 190", Text(cut, "#journey-outcome"));
        Assert.Equal(["Distance 2 100 m record", "Temps 2:11 record", "Éclats 31", "Combo ×4", "Flow ×2", "Au ras ×4", "Meilleure figure Double salto arrière, +900"], Facts(cut));
        Assert.Equal("Prochaine médaille : Or, dans 41 360 points", Text(cut, ".journey-next p"));
        Assert.Equal(["Mission réussie : Réussir 3 figures propres", "Succès : Premier envol · Dans le flow · Deux fois le ciel · Contre-salto",
            "Nouveaux objets : Rose des falaises · Cèdre clair", "Paysage ouvert : Les falaises roses"], cut.FindAll(".journey-gains li").Select(part => part.Words));
        Assert.Equal("+515 XP Niveau 3 atteint", Text(cut, ".journey-xp summary"));
        Assert.Equal(["Distance +80", "Défis +40", "Combo +35", "Médailles +80", "Record battu +20", "Missions +60", "Succès +200"], cut.FindAll(".journey-xp dl div").Select(part => part.Words));

        // A summary that comes late changes nothing.
        await SendAsync(cut, "end-libre-first");
        Assert.Equal("La tempête te rattrape", Text(cut, "h1"));

        await KeyAsync(cut, "R");
        Assert.Equal("start(\"libre\",\"Voyageur\",991)", _engine.CallsTo("start")[^1]);
    }

    [Fact]
    public async Task ZenCountsNothing()
    {
        var cut = await StartRunAsync(JourneyMode.Zen);
        await SendAsync(cut, "end-zen");
        Assert.Equal("Le vent retombe", Text(cut, "h1"));
        Assert.Equal("800 m en 11:40, sans se presser", Text(cut, "#journey-outcome"));
        Assert.Empty(cut.FindAll(".journey-results :is(.journey-facts, .journey-next, .journey-goals, .journey-gains, .journey-level)"));
        await KeyAsync(cut, "Escape");
        Assert.Equal(("title", "Zen"), (Screen(cut), Mode(cut)));
    }

    [Fact]
    public async Task AVoyageGoesOnFromTheChapterWhereItStopped()
    {
        var cut = await StartRunAsync(JourneyMode.Voyage);
        await SendAsync(cut, "end-voyage-halt");
        Assert.Equal("Voyage · halte", Text(cut, ".journey-results .journey-overline"));
        Assert.Equal("Chapitre II, Le vent", Text(cut, "h1"));
        Assert.Equal("Souvenirs 1/3. Le chemin reprend au début du chapitre.", Text(cut, "#journey-outcome"));
        Assert.Equal("Chapitre I, Le départ Le premier feu répond. Souvenirs 2/3 · 2:10", Text(cut, ".journey-arrivals li"));

        await ClickAsync(cut, "Reprendre");
        Assert.Equal("startVoyage(\"ch2\",\"Voyageur\")", _engine.CallsTo("startVoyage")[^1]);
        Assert.Equal("play", Screen(cut));
    }

    [Fact]
    public async Task ARunThatCannotStartAgainSaysItUnderTheResults()
    {
        var cut = await StartRunAsync();
        await SendAsync(cut, "end-libre");
        _engine.Fail("start", new JSException("audio"));
        await ClickAsync(cut, "Encore une");
        Assert.Equal(("results", "Impossible de partir : audio"), (Screen(cut), Text(cut, "[role=alert]")));
        await KeyAsync(cut, "Escape");
        Assert.Equal("title", Screen(cut));
    }

    [Fact]
    public async Task TheEndOfTheVoyageLeadsBackToItsBeginning()
    {
        var cut = await StartRunAsync(JourneyMode.Voyage);
        await SendAsync(cut, "end-voyage-arrival");
        Assert.Equal("ending", Screen(cut));
        Assert.True(HasFocus(cut, ".journey-results"));
        Assert.Equal(JourneyStory.Ending, Text(cut, "h1"));
        Assert.StartsWith("La caravane traverse", Text(cut, ".journey-outcome"), StringComparison.Ordinal);

        await KeyAsync(cut, "Escape");
        Assert.Equal("title", Screen(cut));
        Assert.Equal("Chapitre I sur V · aube Le départ Souvenirs 3/3 · meilleur temps 2:00", Text(cut, ".journey-place"));
        await KeyAsync(cut, "Enter");
        Assert.Equal("startVoyage(\"ch1\",\"Voyageur\")", _engine.CallsTo("startVoyage")[^1]);
    }

    // ------------------------------------------------------------------ notebook
    [Fact]
    public async Task OpeningTheNotebookMarksItsNewsAsSeen()
    {
        var cut = RenderPage();
        Assert.Equal("4 nouveaux", Text(cut, ".journey-bar .journey-new"));
        _engine.Reply("getProgress", JourneyMessages.LaterVisit.Progress with { Unseen = 0 });
        await ClickAsync(cut, "Carnet");
        Assert.Equal(["getCollection()", "getProgress()"], _engine.Calls[^2..]);
        Assert.Equal(["Missions", "Objets 8/41", "Succès 6/29", "Records"], cut.FindAll("#journey-notebook summary").Select(part => part.Words));
        Assert.Empty(cut.FindAll(".journey-bar .journey-new"));
    }

    [Fact]
    public async Task AMissionIsChangedAndAnItemIsWornOneAtATime()
    {
        var cut = RenderPage();
        await ClickAsync(cut, "Carnet");
        _engine.Reply("getProgress", JourneyMessages.LaterVisit.Progress with { Missions = JourneyMessages.FirstVisit.Progress.Missions });
        var answer = _engine.Hold("swapMission");
        var swap = cut.Find(".journey-missions button").ClickAsync();
        Assert.All(cut.FindAll(".journey-missions button, .journey-items button"), button => Assert.True(button.HasAttribute("disabled")));
        answer.SetResult();
        await swap;
        Assert.Equal(["swapMission(\"M30\")", "getProgress()"], _engine.Calls[^2..]);
        Assert.Contains("Prendre le passage haut 2 fois", Text(cut, ".journey-missions"), StringComparison.Ordinal);

        // The first one is worn already.
        await cut.FindAll(".journey-items button")[0].ClickAsync();
        Assert.Empty(_engine.CallsTo("equipCosmetic"));
        await cut.FindAll(".journey-items button")[1].ClickAsync();
        Assert.Equal(["equipCosmetic(\"S1\")", "getCollection()", "getProgress()"], _engine.Calls[^3..]);
    }

    // ------------------------------------------------------------------ settings
    [Fact]
    public async Task EverySettingIsAppliedToThePageAndSentToTheEngine()
    {
        var cut = RenderPage();
        foreach (var (legend, option, patch) in new[]
        {
            ("Saut", "Deux appuis", "{\"jumpMode\":\"toggle\"}"), ("Bouton Sauter", "Gauche", "{\"touchButton\":\"left\"}"),
            ("Taille du texte", "150 %", "{\"textSize\":150}"), ("Récit du Voyage", "Grand", "{\"subtitleSize\":\"l\"}"),
            ("Contraste", "Renforcé", "{\"hudContrast\":\"high\"}"), ("Couleurs", "Daltonisme", "{\"palette\":\"colorblind\"}"),
            ("Mouvements", "Réduits", "{\"reducedMotion\":\"on\"}"), ("Effets", "Réduits", "{\"graphics\":\"reduced\"}")
        })
        {
            await Option().ChangeAsync(true);
            Assert.Equal($"applySettings({patch})", _engine.CallsTo("applySettings")[^1]);
            Assert.True(Option().HasAttribute("checked"));

            IElement Option() => cut.FindAll(".journey-choice").Single(group => group.QuerySelector("legend")!.Words == legend)
                .QuerySelectorAll("label").Single(label => label.Words == option).QuerySelector("input")!;
        }
        Assert.Equal(["150", "high", "colorblind", "l", "on"], SettingNames.Select(cut.Find(".journey").GetAttribute));

        foreach (var (index, channel) in VolumeChannels.Index())
        {
            await cut.FindAll(".journey-slider input")[index].InputAsync("45");
            Assert.Equal($"applySettings({{\"volumes\":{{\"{channel}\":45}}}})", _engine.CallsTo("applySettings")[^1]);
        }
        Assert.All(cut.FindAll(".journey-slider output"), volume => Assert.Equal("45 %", volume.Words));

        await KeyAsync(cut, "M");
        Assert.Equal("applySettings({\"sound\":false})", _engine.CallsTo("applySettings")[^1]);
        Assert.All(cut.FindAll(".journey-slider input"), volume => Assert.True(volume.HasAttribute("disabled")));
        await cut.Find(".journey-switch input").ChangeAsync(true);
        Assert.Equal("applySettings({\"sound\":true})", _engine.CallsTo("applySettings")[^1]);

        await ClickAsync(cut, "Plein écran");
        Assert.Single(_engine.CallsTo("toggleFullscreen"));
        await cut.Find(".journey-name input").ChangeAsync(" Nova ");
        await KeyAsync(cut, "Enter");
        Assert.Equal(["start(\"libre\",\"Nova\",null)"], _engine.CallsTo("start"));
        Assert.Empty(cut.FindAll(".journey-name"));
    }

    // ------------------------------------------------------------------ every screen
    /// <summary>What no screen may forget: a panel for each button that opens one, one button for each key, French spaces.</summary>
    [Fact]
    public async Task EveryScreenKeepsItsPromises()
    {
        FirstVisit();
        var cut = RenderPage();
        await ClickAsync(cut, "Carnet");
        Check();
        await KeyAsync(cut, "Enter");
        Check();
        await KeyAsync(cut, "Enter");
        await PauseAsync(cut, "pause-voyage");
        Check();
        await SendAsync(cut, "end-voyage-arrival");
        Check();
        await KeyAsync(cut, "Escape");
        await KeyAsync(cut, "ArrowDown");
        await ClickAsync(cut, "Carnet");
        Check();
        await KeyAsync(cut, "Enter");
        await PauseAsync(cut, "pause-libre");
        Check();
        await SendAsync(cut, "end-libre");
        Check();

        void Check()
        {
            Assert.All(cut.FindAll("[commandfor]"), button => Assert.Single(cut.FindAll($"dialog#{button.GetAttribute("commandfor")}")));
            var keys = cut.FindAll("[aria-keyshortcuts]").SelectMany(button => button.GetAttribute("aria-keyshortcuts")!.Split(' ')).ToArray();
            Assert.NotEmpty(keys);
            Assert.Equal(keys.Distinct(), keys);
            Assert.Single(cut.FindAll("h1"));
            Assert.DoesNotMatch("[ \n][:;!?»%]|«[ \n]", cut.Find(".journey").TextContent);
        }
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
        var download = _engine.Hold("import");
        await Render<JourneyIsland>().Instance.DisposeAsync();
        download.SetResult();
        Assert.True(_engine.Disposed);
        Assert.Empty(_engine.Calls);
    }

    [Fact]
    public async Task AClosedCircuitDoesNotBreakThePage()
    {
        var cut = await StartRunAsync();
        await PauseAsync(cut, "pause-libre");
        _engine.Fail("togglePause", new JSDisconnectedException("closed"));
        _engine.Fail("dispose", new JSDisconnectedException("closed"));
        await ClickAsync(cut, "Reprendre");
        Assert.Single(cut.FindAll(".journey-pause"));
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
        await KeyAsync(cut, "Enter").ConfigureAwait(true);
        Assert.Equal("play", Screen(cut));
        return cut;
    }

    private static Task PauseAsync(IRenderedComponent<JourneyIsland> cut, string message) => PauseAsync(cut, JourneyMessages.Run(message));

    /// <summary>In the order of the engine: the summary, then the pause.</summary>
    private static async Task PauseAsync(IRenderedComponent<JourneyIsland> cut, JourneyRunSummary summary)
    {
        await cut.InvokeAsync(() => cut.Instance.OnRunSummary(summary)).ConfigureAwait(true);
        await cut.InvokeAsync(() => cut.Instance.SetPaused(true)).ConfigureAwait(true);
    }

    private static Task SendAsync(IRenderedComponent<JourneyIsland> cut, string message) =>
        cut.InvokeAsync(() => cut.Instance.OnRunSummary(JourneyMessages.Run(message)));

    /// <summary>What the script does of a key: it presses the button that declares it (<c>runtime/input/shortcuts.ts</c>).</summary>
    private static Task KeyAsync(IRenderedComponent<JourneyIsland> cut, string key) =>
        cut.FindAll("button[aria-keyshortcuts]:enabled").Single(button => button.GetAttribute("aria-keyshortcuts")!.Split(' ').Contains(key)).ClickAsync();

    private static Task ClickAsync(IRenderedComponent<JourneyIsland> cut, string label) =>
        cut.FindAll("button:enabled").Single(button => button.Words.StartsWith(label, StringComparison.Ordinal)).ClickAsync();

    private static string? Screen(IRenderedComponent<JourneyIsland> cut) => cut.Find(".journey").GetAttribute("data-screen");

    private static string Mode(IRenderedComponent<JourneyIsland> cut) => Text(cut, ".journey-modes [aria-pressed=true]");

    private static IEnumerable<string> Facts(IRenderedComponent<JourneyIsland> cut) => cut.FindAll(".journey-facts div").Select(part => part.Words);

    private static string Text(IRenderedComponent<JourneyIsland> cut, string selector) => cut.Find(selector).Words;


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
        foreach (var element in cut.FindAll("[tabindex]"))
        {
            if (element.Attributes.FirstOrDefault(a => a.Name.EndsWith("elementreference", StringComparison.OrdinalIgnoreCase)) is { Value.Length: > 0 } reference)
                _references[reference.Value] = Describe(element);
        }
    }

    private bool HasFocus(IRenderedComponent<JourneyIsland> cut, string selector) =>
        selector == ".journey-stage"
            ? _engine.FocusedElement == _engine.Stage
            : _references.GetValueOrDefault(_engine.FocusedElement ?? "") == Describe(cut.Find(selector));

    private static string Describe(IElement element) => string.Join('|', element.TagName, element.Id, element.ClassName);
}
