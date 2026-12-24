using Bunit;
using JeremyEtu.Client.Islands.Journey.Models;
using JeremyEtu.Client.Islands.Journey.Screens;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Components.Web;

namespace JeremyEtu.Tests;

/// <summary>Each screen of Horizons alone, given what the engine sends.</summary>
public sealed class JourneyScreenTests : BunitContext
{
    private static readonly JourneyProgress Later = JourneyMessages.LaterVisit.Progress;

    [Fact]
    public void JourneyTextFormatsNumbersAndTimesForFrenchReaders()
    {
        Assert.Equal("1\u202F234", JourneyText.Format(1234));
        Assert.Equal("9\u202F000\u202F000\u202F000", JourneyText.Format(9_000_000_000L));
        Assert.Equal("1:05", JourneyText.FormatTime(65.4));
        Assert.Equal("0:00", JourneyText.FormatTime(0));
        Assert.Equal(["", "", "s", "x"], [JourneyText.Plural(0), JourneyText.Plural(1), JourneyText.Plural(2), JourneyText.Plural(2, "x")]);
    }

    [Fact]
    public void IconSpriteDefinesEverySymbolTheScreensReference()
    {
        var sprite = Render<IconSprite>().Markup;
        foreach (var name in new[] { "back", "star", "check", "lock", "flag", "shard", "swap", "wind", "book", "horizon" })
        {
            Assert.Contains($"id=\"hz-i-{name}\"", sprite, StringComparison.Ordinal);
        }
    }

    // ------------------------------------------------------------------ parts
    [Fact]
    public void ChoiceGroupMarksTheCurrentOptionAndReportsClicks()
    {
        string? applied = null;
        var cut = Render<ChoiceGroup<string>>(p => p
            .Add(c => c.Legend, "Contraste")
            .Add(c => c.Options, [("standard", "Standard"), ("high", "Renforcé")])
            .Add(c => c.Current, "high")
            .Add(c => c.Note, "Une note")
            .Add(c => c.OnApply, mode => applied = mode));

        Assert.Equal("Contraste", cut.Find("legend").TextContent);
        Assert.Equal(["false", "true"], cut.FindAll("button").Select(b => b.GetAttribute("aria-pressed")));
        Assert.Equal("Une note", cut.Find(".journey-choice-note").TextContent);

        cut.FindAll("button")[0].Click();
        Assert.Equal("standard", applied);
    }

    [Fact]
    public void ChoiceGroupOmitsTheNoteWhenNoneIsGiven()
    {
        var cut = Render<ChoiceGroup<string>>(p => p.Add(c => c.Options, [("a", "A")]).Add(c => c.Current, "a"));
        Assert.Empty(cut.FindAll(".journey-choice-note"));
    }

    [Fact]
    public void SheetHeadLabelsTheBackButtonAndInvokesIt()
    {
        var back = 0;
        var cut = Render<SheetHead>(p => p.Add(c => c.Id, "title-id").Add(c => c.Title, "Missions").Add(c => c.OnBack, () => back++));
        Assert.Equal("title-id", cut.Find("h1").Id);
        Assert.Equal("-1", cut.Find("h1").GetAttribute("tabindex"));
        Assert.Contains("Échap", cut.Find("button").GetAttribute("aria-label"), StringComparison.Ordinal);
        cut.Find("button").Click();
        Assert.Equal(1, back);
    }

    [Fact]
    public void ProfileStripShowsProgressTowardsTheNextLevel()
    {
        var profile = new PlayerProfile(3, 250, 1000, 4, "Éclaireur");
        var cut = Render<ProfileStrip>(p => p.Add(c => c.Profile, profile));
        Assert.Contains("Niveau 3", cut.Find(".journey-profile-head strong").TextContent, StringComparison.Ordinal);
        Assert.Contains("Éclaireur", cut.Markup, StringComparison.Ordinal);
        Assert.Contains("4", cut.Find(".journey-stars").TextContent, StringComparison.Ordinal);
        Assert.Contains("scaleX(0.25)", cut.Find(".journey-bar i").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("vers le niveau 4", cut.Find(".journey-bar").GetAttribute("aria-label"), StringComparison.Ordinal);
        Assert.Contains("250 / 1\u202F000 XP", cut.Find("small").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void ProfileStripCompactHidesTheCaptionAndTheLastLevelFillsTheBar()
    {
        var capped = new PlayerProfile(50, 0, 0, 0, "Légende");
        var cut = Render<ProfileStrip>(p => p.Add(c => c.Profile, capped).Add(c => c.Compact, true));
        Assert.Contains("is-compact", cut.Find(".journey-profile").ClassName, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll("small"));
        Assert.Empty(cut.FindAll(".journey-stars"));
        Assert.Contains("scaleX(1)", cut.Find(".journey-bar i").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Equal("Niveau maximal atteint", cut.Find(".journey-bar").GetAttribute("aria-label"));
    }

    // ------------------------------------------------------------------ title
    [Fact]
    public void TheTitleWaitsForTheLandscapeThenRaisesItsActions()
    {
        var clicks = new List<string>();
        var cut = Title(JourneyMode.Voyage, LaunchState.Loading);
        Assert.True(cut.Find(".journey-start").HasAttribute("disabled"));
        Assert.Contains("Préparation…", cut.Find(".journey-start").TextContent, StringComparison.Ordinal);
        Assert.Equal("true", cut.Find(".journey-start").GetAttribute("aria-busy"));

        cut.Render(p => p
            .Add(c => c.Launch, LaunchState.Ready)
            .Add(c => c.OnStart, () => clicks.Add("start")).Add(c => c.OnModes, () => clicks.Add("modes"))
            .Add(c => c.OnMissions, () => clicks.Add("missions")).Add(c => c.OnCollection, () => clicks.Add("collection")));
        Assert.False(cut.Find(".journey-start").HasAttribute("disabled"));
        Assert.Contains("Continuer le voyage", cut.Find(".journey-start").TextContent, StringComparison.Ordinal);
        Assert.Equal("4 nouveaux", cut.Find(".journey-new").TextContent);
        Assert.NotEmpty(cut.FindAll(".journey-profile.is-compact"));

        foreach (var label in new[] { "Continuer", "Choisir", "Missions", "Collection" })
        {
            cut.FindAll("button").Single(b => b.TextContent.Contains(label, StringComparison.Ordinal)).Click();
        }
        Assert.Equal(["start", "modes", "missions", "collection"], clicks);
    }

    [Theory]
    [InlineData(JourneyMode.Zen, "#hz-i-wind", "Zen · L’aube des dunes", "Partir")]
    [InlineData(JourneyMode.Voyage, "#hz-i-book", "Voyage · chapitre II — Le vent", "Continuer le voyage")]
    [InlineData(JourneyMode.Libre, "#hz-i-horizon", "Libre · L’aube des dunes", "Partir")]
    public void TheTitleTellsWhatTheButtonStarts(JourneyMode mode, string icon, string context, string start)
    {
        var cut = Title(mode, LaunchState.Ready);
        Assert.Equal(icon, cut.Find(".journey-context use").GetAttribute("href"));
        Assert.Equal(context, cut.Find(".journey-context span").TextContent);
        Assert.StartsWith(start, cut.Find(".journey-start").TextContent.Trim(), StringComparison.Ordinal);
        // What concerns one mode shows in this mode only.
        Assert.Equal(mode == JourneyMode.Voyage ? 1 : 0, cut.FindAll("[role=alert]").Count);
        Assert.Equal(mode == JourneyMode.Libre ? 1 : 0, cut.FindAll(".journey-title-record").Count);
    }

    private IRenderedComponent<TitleScreen> Title(JourneyMode mode, LaunchState launch) => Render<TitleScreen>(p => p
        .Add(c => c.Mode, mode).Add(c => c.Level, JourneyMessages.LaterVisit.Levels[0]).Add(c => c.ChapterId, "ch2").Add(c => c.Progress, Later)
        .Add(c => c.Launch, launch).Add(c => c.VoyageNote, "Note du voyage"));

    // ------------------------------------------------------------------ missions
    [Fact]
    public void MissionsTellTheirPlaceTheirRewardAndTheirHint()
    {
        string? swapped = null;
        var achievements = 0;
        var cut = Render<MissionsScreen>(p => p
            .Add(c => c.Progress, Later).Add(c => c.OnSwap, id => swapped = id).Add(c => c.OnOpenAchievements, () => achievements++));

        var missions = cut.FindAll(".journey-mission");
        Assert.Equal(3, missions.Count);
        Assert.Contains("AU FIL DES VOYAGES", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("2 / 4", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("+250 XP · Poussière d’étoiles", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("scaleX(0.5)", missions[0].QuerySelector(".journey-bar i")!.GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("Indice · Charge à fond", missions[1].TextContent, StringComparison.Ordinal);
        Assert.Contains("EN UNE DESCENTE · Les arches de lune · écho", missions[2].TextContent, StringComparison.Ordinal);
        Assert.Contains("0 / 1\u202F500", missions[2].TextContent, StringComparison.Ordinal);

        cut.FindAll(".journey-link-button")[1].Click();
        Assert.Equal("M09", swapped);
        cut.Find("button.journey-secondary").Click();
        Assert.Equal(1, achievements);
        Assert.Contains("Succès 6 / 29", cut.Find("button.journey-secondary").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void OneMissionIsSwappedAtATime()
    {
        var cut = Render<MissionsScreen>(p => p.Add(c => c.Progress, Later).Add(c => c.Busy, true));
        Assert.All(cut.FindAll(".journey-link-button"), swap => Assert.True(swap.HasAttribute("disabled")));
    }

    // ------------------------------------------------------------------ settings
    [Fact]
    public void SettingsFieldsReflectCurrentSettingsAndForwardChoices()
    {
        JourneySettingsPatch? patch = null;
        string? renamed = null;
        var settings = new JourneySettings { JumpMode = JumpMode.Toggle, TextSize = 125, Volumes = new() { Master = 40 } };
        var cut = Render<SettingsFields>(p => p
            .Add(c => c.Settings, settings).Add(c => c.PlayerName, "Ysé")
            .Add(c => c.OnChange, value => patch = value).Add(c => c.PlayerNameChanged, name => renamed = name));

        Assert.Equal(["Charge du saut", "Bouton Sauter", "Taille du texte", "Contraste", "Couleurs des états", "Sous-titres du récit", "Animations", "Effets"],
            cut.FindAll("legend").Select(l => l.TextContent));
        Assert.Equal("40", cut.Find("input[type=range]").GetAttribute("value"));
        var pressed = cut.FindAll("button[aria-pressed=true]").Select(b => b.TextContent.Trim()).ToArray();
        Assert.Contains("Appui pour basculer", pressed);
        Assert.Contains("125 %", pressed);
        Assert.Contains("Un appui plonge", cut.Markup, StringComparison.Ordinal);

        cut.FindAll("button").Single(b => b.TextContent.Trim() == "Renforcé").Click();
        Assert.Equal(new() { HudContrast = HudContrast.High }, patch);
        cut.FindAll("button").Single(b => b.TextContent.Trim() == "Maintenir").Click();
        Assert.Equal(new() { JumpMode = JumpMode.Hold }, patch);
        cut.FindAll("input[type=range]")[1].Input("155");
        Assert.Equal(new() { Volumes = new() { Music = 100 } }, patch);
        patch = null;
        cut.FindAll("input[type=range]")[1].Input("fort");
        Assert.Null(patch);
        cut.Find("input[maxlength='24']").Change("Nova");
        Assert.Equal("Nova", renamed);
    }

    [Fact]
    public void SettingsFieldsHideTheNameFieldDuringARun()
    {
        var cut = Render<SettingsFields>(p => p.Add(c => c.Settings, new()).Add(c => c.Running, true));
        Assert.Empty(cut.FindAll("input[maxlength='24']"));
        Assert.Contains("Auto : réduits", cut.Markup, StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ collection
    [Fact]
    public void TheCollectionShowsThatItIsOnItsWay()
    {
        var cut = Render<CollectionScreen>(p => p.Add(c => c.Collection, null));
        Assert.Contains("Ouverture du carnet", cut.Find("[role=status]").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void CollectionTabsReflectTheSelectionAndRaiseChanges()
    {
        var selected = new List<CollectionTab>();
        var cut = Render<CollectionScreen>(p => p
            .Add(c => c.Collection, JourneyMessages.Collection).Add(c => c.Tab, CollectionTab.Achievements).Add(c => c.TabChanged, selected.Add));

        var tabs = cut.FindAll("[role=tab]");
        Assert.Equal(["false", "true", "false"], tabs.Select(t => t.GetAttribute("aria-selected")));
        Assert.Equal(["-1", "0", "-1"], tabs.Select(t => t.GetAttribute("tabindex")));
        cut.FindAll("[role=tab]")[2].Click();
        cut.FindAll("[role=tab]")[0].Click();
        Assert.Equal([CollectionTab.Records, CollectionTab.Items], selected);
    }

    [Fact]
    public void ItemsAreGroupedAndOnlyThoseOfThePlayerCanBeEquipped()
    {
        Cosmetic? equipped = null;
        var cut = Render<CollectionScreen>(p => p.Add(c => c.Collection, JourneyMessages.Collection).Add(c => c.OnEquip, item => equipped = item));

        Assert.Equal(["Écharpes 4/14", "Planches 2/9", "Traînées 1/9", "Tenues 1/9"], cut.FindAll("h2").Select(h => h.TextContent.Trim()));
        var buttons = cut.FindAll(".journey-tile button");
        Assert.Equal(8, buttons.Count);
        Assert.Equal("true", buttons[0].GetAttribute("aria-pressed"));
        Assert.Contains("Équipé", buttons[0].TextContent, StringComparison.Ordinal);
        Assert.Equal("false", buttons[1].GetAttribute("aria-pressed"));
        Assert.Contains("Nouveau", buttons[1].TextContent, StringComparison.Ordinal);
        Assert.Contains("--tile-color:#f7c9a0", cut.FindAll(".journey-tile")[1].GetAttribute("style"), StringComparison.Ordinal);
        var locked = cut.Find(".journey-tile.is-locked");
        Assert.Contains("Verrouillé. Atteindre le niveau 6", locked.TextContent, StringComparison.Ordinal);
        Assert.Empty(locked.QuerySelectorAll("button"));

        buttons[1].Click();
        Assert.Equal("Fil d’aube", equipped?.Name);

        cut.Render(p => p.Add(c => c.Busy, true));
        Assert.All(cut.FindAll(".journey-tile button"), button => Assert.True(button.HasAttribute("disabled")));
    }

    [Fact]
    public void AchievementsListThoseOfThePlayerFirst()
    {
        var cut = Render<CollectionScreen>(p => p.Add(c => c.Collection, JourneyMessages.Collection).Add(c => c.Tab, CollectionTab.Achievements));
        var rows = cut.FindAll(".journey-achievements li");
        Assert.Equal(29, rows.Count);
        Assert.All(rows.Take(6), row => Assert.Contains("obtenu ·", row.TextContent, StringComparison.Ordinal));
        Assert.All(rows.Skip(6), row => Assert.Contains("à obtenir ·", row.TextContent, StringComparison.Ordinal));
        Assert.Contains("6 / 29 succès obtenus", cut.Find(".journey-context").TextContent, StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ records
    [Fact]
    public void WithoutAnyRunTheRecordsInviteToRide()
    {
        var none = JourneyMessages.Collection with { Records = [], Lifetime = new(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0) };
        var cut = Render<RecordsPanel>(p => p.Add(c => c.Collection, none));
        Assert.Contains("Aucun record", cut.Find(".journey-note").TextContent, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll("h2"));
    }

    [Fact]
    public void RecordsListTheLandscapesAndWhatHasBegun()
    {
        var cut = Render<RecordsPanel>(p => p.Add(c => c.Collection, JourneyMessages.Collection));
        Assert.Equal("L’aube des dunes", cut.Find(".journey-records strong").TextContent);
        Assert.Equal("8\u202F640 pts · 2\u202F100 m · 2:11 · ×4 · Double salto arrière", cut.Find(".journey-records small").TextContent);
        Assert.Equal("Argent", cut.Find(".journey-medal").TextContent.Trim());
        var totals = cut.FindAll(".is-lifetime div").Select(total => total.TextContent).ToArray();
        Assert.Equal(["Courses en Libre2", "Meilleur score8\u202F640", "Plus longue course2:11", "Temps face à la tempête3:09"], totals[..4]);
        Assert.DoesNotContain(totals, total => total.StartsWith("Passages au ras", StringComparison.Ordinal));
        // The stars begin after the last level.
        Assert.Empty(cut.FindAll(".journey-achievements"));
    }

    [Fact]
    public void StarsComeWithTheirRewards()
    {
        var collection = JourneyMessages.Collection;
        var rewards = collection.StarRewards.Select(reward => reward with { Reached = reward.Stars <= 7 }).ToArray();
        var cut = Render<RecordsPanel>(p => p.Add(c => c.Collection, collection with { Stars = 7, StarRewards = rewards }));
        Assert.Contains("Étoiles · 7", cut.Markup, StringComparison.Ordinal);
        var rows = cut.FindAll(".journey-achievements li");
        Assert.Equal(("is-done", "5 étoilesObjet · Voie lactée"), (rows[0].ClassName, rows[0].TextContent.Trim()));
        Assert.Equal(("is-locked", "10 étoilesTitre · Astre errant"), (rows[1].ClassName, rows[1].TextContent.Trim()));
    }

    // ------------------------------------------------------------------ results
    [Theory]
    [InlineData("Space", " ", "again")]
    [InlineData("Enter", "Enter", "again")]
    [InlineData("KeyR", "r", "replay 991")]
    [InlineData("Escape", "Escape", "title")]
    public async Task AFreshKeyOnTheResultsPlaysAgainReplaysOrLeaves(string code, string key, string action)
    {
        var clock = new ManualClock();
        var actions = new List<string>();
        var run = JourneyMessages.Run("end-libre");
        var cut = Render<ResultsScreen>(p => p
            .Add(c => c.Mode, JourneyMode.Libre).Add(c => c.Summary, run).Add(c => c.End, run.End).Add(c => c.LevelId, "aube-des-dunes")
            .Add(c => c.Launch, LaunchState.Ready).Add(c => c.Clock, clock)
            .Add(c => c.OnPlayAgain, () => actions.Add("again")).Add(c => c.OnReplay, seed => actions.Add($"replay {seed}"))
            .Add(c => c.OnTitle, () => actions.Add("title")));
        var results = cut.Find(".journey-results");
        await results.TriggerEventAsync("onfocus", new FocusEventArgs());

        // Still held from the run: it only shows everything.
        await PressAsync();
        Assert.Empty(actions);
        Assert.Contains("is-skipped", cut.Find(".journey-results").ClassName, StringComparison.Ordinal);

        clock.Advance(TimeSpan.FromSeconds(1));
        await results.KeyUpAsync(new KeyboardEventArgs { Key = key, Code = code });
        Assert.Empty(actions);
        await PressAsync();
        Assert.Equal([action], actions);

        // A focused button keeps its own keys; Escape still leaves.
        await results.TriggerEventAsync("onblur", new FocusEventArgs());
        await PressAsync();
        Assert.Equal(action == "title" ? 2 : 1, actions.Count);

        async Task PressAsync()
        {
            await results.KeyDownAsync(new KeyboardEventArgs { Key = key, Code = code }).ConfigureAwait(true);
            await results.KeyUpAsync(new KeyboardEventArgs { Key = key, Code = code }).ConfigureAwait(true);
        }
    }

    private sealed class ManualClock : TimeProvider
    {
        private long _ticks;

        public override long TimestampFrequency => TimeSpan.TicksPerSecond;

        public override long GetTimestamp() => _ticks;

        public void Advance(TimeSpan time) => _ticks += time.Ticks;
    }
}
