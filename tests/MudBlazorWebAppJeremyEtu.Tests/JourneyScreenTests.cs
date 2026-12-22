using System.Text.Json;
using Bunit;
using Microsoft.AspNetCore.Components;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens;
using MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class JourneyScreenTests : BunitContext
{
    private static MetaView Meta(string json) => MetaView.Parse(JsonElement.Parse(json))!;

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
    public void ChoiceGroupMarksTheCurrentOptionAndReportsClicks()
    {
        string? applied = null;
        var cut = Render<ChoiceGroup<string>>(p => p
            .Add(c => c.Legend, "Contraste")
            .Add(c => c.Options, [("standard", "Standard"), ("high", "Renforcé")])
            .Add(c => c.Current, "high")
            .Add(c => c.Note, "Une note")
            .Add(c => c.OnApply, EventCallback.Factory.Create<string>(this, mode => applied = mode)));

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
        var cut = Render<SheetHead>(p => p
            .Add(c => c.Id, "title-id").Add(c => c.Title, "Missions")
            .Add(c => c.OnBack, EventCallback.Factory.Create(this, () => back++)));
        Assert.Equal("title-id", cut.Find("h2").Id);
        Assert.Equal("-1", cut.Find("h2").GetAttribute("tabindex"));
        Assert.Contains("Échap", cut.Find("button").GetAttribute("aria-label"), StringComparison.Ordinal);
        cut.Find("button").Click();
        Assert.Equal(1, back);
    }

    [Fact]
    public void ProfileStripShowsProgressTowardsTheNextLevel()
    {
        var profile = new MetaProfile(3, 250, 1000, 4, false, "Éclaireur");
        var cut = Render<ProfileStrip>(p => p.Add(c => c.Profile, profile));
        Assert.Contains("Niveau 3", cut.Find(".journey-profile-head strong").TextContent, StringComparison.Ordinal);
        Assert.Contains("Éclaireur", cut.Markup, StringComparison.Ordinal);
        Assert.Contains("4", cut.Find(".journey-stars").TextContent, StringComparison.Ordinal);
        Assert.Contains("scaleX(0.25)", cut.Find(".journey-bar i").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("vers le niveau 4", cut.Find(".journey-bar").GetAttribute("aria-label"), StringComparison.Ordinal);
        Assert.Contains("250 / 1\u202F000 XP", cut.Find("small").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void ProfileStripCompactHidesTheCaptionAndCappedLevelsFillTheBar()
    {
        var capped = new MetaProfile(50, 0, 0, 0, true, "Légende");
        var cut = Render<ProfileStrip>(p => p.Add(c => c.Profile, capped).Add(c => c.Compact, true));
        Assert.Contains("is-compact", cut.Find(".journey-profile").ClassName, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll("small"));
        Assert.Empty(cut.FindAll(".journey-stars"));
        Assert.Contains("scaleX(1)", cut.Find(".journey-bar i").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Equal("Niveau maximal atteint", cut.Find(".journey-bar").GetAttribute("aria-label"));
    }

    [Fact]
    public void MissionsScreenExplainsWhenProgressionIsUnavailable()
    {
        var cut = Render<MissionsScreen>();
        Assert.Contains("pas encore disponible", cut.Find(".journey-note").TextContent, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll(".journey-mission"));
    }

    [Fact]
    public void MissionsScreenListsMissionsAndOnlyOffersSwapsForUnfinishedOnes()
    {
        var meta = Meta("""
            {"profile":{"name":"Ysé","level":2,"into":10,"needed":100,"stars":0,"title":"Voyageur"},
             "missions":[
               {"id":"m1","scopeLabel":"Libre","text":"Faire 3 saltos","progress":1,"target":3,"xp":40,"hint":"Au sommet","reward":{"name":"Écharpe"}},
               {"id":"m2","scopeLabel":"Voyage","text":"Finir","progress":5,"target":5,"done":true,"xp":10,"biomeName":"Dunes","echo":true},
               {"text":"sans identifiant"}],
             "achievements":{"unlocked":2,"total":9}}
            """);
        string? swapped = null;
        var achievements = 0;
        var cut = Render<MissionsScreen>(p => p
            .Add(c => c.Meta, meta)
            .Add(c => c.OnSwap, EventCallback.Factory.Create<string>(this, id => swapped = id))
            .Add(c => c.OnOpenAchievements, EventCallback.Factory.Create(this, () => achievements++)));

        var missions = cut.FindAll(".journey-mission");
        Assert.Equal(2, missions.Count);
        Assert.Contains("1 / 3", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("+40 XP · Écharpe", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("Indice · Au sommet", missions[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("is-done", missions[1].ClassName, StringComparison.Ordinal);
        Assert.Contains("Réussie", missions[1].TextContent, StringComparison.Ordinal);
        Assert.Contains("Voyage · Dunes · écho", missions[1].TextContent, StringComparison.Ordinal);
        Assert.Single(cut.FindAll(".journey-link-button"));

        cut.Find(".journey-link-button").Click();
        Assert.Equal("m1", swapped);
        cut.Find("button.journey-secondary").Click();
        Assert.Equal(1, achievements);
        Assert.Contains("Succès 2 / 9", cut.Find("button.journey-secondary").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void MissionsCannotBeSwappedDuringARunOrWhileBusy()
    {
        var meta = Meta("""{"missions":[{"id":"m1","text":"Faire","target":2}],"inRun":true}""");
        var cut = Render<MissionsScreen>(p => p.Add(c => c.Meta, meta));
        Assert.True(cut.Find(".journey-link-button").HasAttribute("disabled"));

        var idle = Meta("""{"missions":[{"id":"m1","text":"Faire","target":2}]}""");
        var busy = Render<MissionsScreen>(p => p.Add(c => c.Meta, idle).Add(c => c.Busy, true));
        Assert.True(busy.Find(".journey-link-button").HasAttribute("disabled"));
        Assert.False(Render<MissionsScreen>(p => p.Add(c => c.Meta, idle)).Find(".journey-link-button").HasAttribute("disabled"));
    }

    [Fact]
    public void MissionsScreenInvitesPlayersToStartWhenThereAreNone()
    {
        var cut = Render<MissionsScreen>(p => p.Add(c => c.Meta, Meta("{}")));
        Assert.Contains("Aucune mission", cut.Markup, StringComparison.Ordinal);
    }

    [Fact]
    public void MetaViewParsingIsTolerantOfDriftedPayloads()
    {
        Assert.Null(MetaView.Parse(JsonElement.Parse("[1]")));
        var meta = Meta("""
            {"profile":{"level":0,"into":-5,"needed":"x"},"unseen":-3,
             "biomes":[{"levelId":"dunes","unlocked":false,"best":-1,"record":{"score":12.9,"medal":99}},{"nolevel":true}],
             "medals":[{"name":"Or","tier":3,"score":900},{"tier":1}],
             "save":{"status":"new"}}
            """);
        Assert.Equal("Voyageur", meta.Profile!.Title);
        Assert.Equal(1, meta.Profile.Level);
        Assert.Equal(0, meta.Profile.Into);
        Assert.Equal(0, meta.Unseen);
        var biome = meta.Biome("dunes")!;
        Assert.False(meta.IsUnlocked("dunes"));
        Assert.True(meta.IsUnlocked("inconnu"));
        Assert.False(biome.Unlocked);
        Assert.Equal(0, biome.Best);
        Assert.Equal(12, biome.Record!.Score);
        Assert.Equal(4, biome.Record.Medal);
        Assert.Equal("Or", Assert.Single(meta.Medals).Name);
        Assert.True(meta.FirstLaunch);
    }

    [Fact]
    public void SettingsFieldsReflectCurrentSettingsAndForwardChoices()
    {
        JourneySettingsPatch? patch = null;
        string? renamed = null;
        var settings = new JourneySettings { JumpMode = JumpMode.Toggle, TextSize = 125, Volumes = new JourneyVolumes { Master = 40 } };
        var cut = Render<SettingsFields>(p => p
            .Add(c => c.Settings, settings)
            .Add(c => c.PlayerName, "Ysé")
            .Add(c => c.OnChange, EventCallback.Factory.Create<JourneySettingsPatch>(this, v => patch = v))
            .Add(c => c.PlayerNameChanged, EventCallback.Factory.Create<string?>(this, v => renamed = v)));

        var legends = cut.FindAll("legend").Select(l => l.TextContent).ToArray();
        Assert.Equal(["Charge du saut", "Bouton Sauter", "Taille du texte", "Contraste", "Couleurs des états", "Sous-titres du récit", "Animations", "Effets"], legends);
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
        var cut = Render<SettingsFields>(p => p.Add(c => c.Settings, new JourneySettings()).Add(c => c.Running, true));
        Assert.Empty(cut.FindAll("input[maxlength='24']"));
        Assert.Contains("Auto : réduits", cut.Markup, StringComparison.Ordinal);
    }

    private static CollectionData Collection(string json) => CollectionData.Parse(JsonElement.Parse(json))!;

    [Fact]
    public void RecordsPanelInvitesPlayersToRaceWhenThereAreNoRecords()
    {
        Assert.Contains("Aucun record", Render<RecordsPanel>().Markup, StringComparison.Ordinal);
        var empty = RecordsData.Parse(JsonElement.Parse("""{"levels":[],"lifetime":{"tricks":0}}"""));
        Assert.Contains("Aucun record", Render<RecordsPanel>(p => p.Add(c => c.Data, empty)).Markup, StringComparison.Ordinal);
    }

    [Fact]
    public void RecordsPanelFormatsLevelRecordsLifetimeStatsAndStarRewards()
    {
        var data = RecordsData.Parse(JsonElement.Parse("""
            {"levels":[{"levelId":"dunes","name":"Dunes","score":12345,"distance":900,"seconds":75,"combo":3,"medal":2,"medalName":"Argent","trick":{"name":"Salto"}}],
             "lifetime":{"bestScore":12345,"longestStorm":125,"tricks":0},
             "stars":3,
             "starRewards":[{"stars":1,"kind":"title","name":"Éclaireur","reached":true},{"stars":5,"kind":"item","name":"Cape","reached":false},{"stars":9,"kind":"none"}]}
            """));
        var cut = Render<RecordsPanel>(p => p.Add(c => c.Data, data));

        Assert.Contains("Dunes", cut.Find(".journey-records strong").TextContent, StringComparison.Ordinal);
        Assert.Contains("12\u202F345 pts · 900 m · 1:15 · ×3 · Salto", cut.Find(".journey-records small").TextContent, StringComparison.Ordinal);
        Assert.Equal("Argent", cut.Find(".journey-medal").TextContent.Trim());
        var stats = cut.FindAll(".is-lifetime div").Select(d => d.TextContent).ToArray();
        Assert.Equal(["Meilleur score12\u202F345", "Plus longue course2:05"], stats);
        Assert.Contains("Étoiles · 3", cut.Markup, StringComparison.Ordinal);
        var rewards = cut.FindAll(".journey-achievements li");
        Assert.Equal(2, rewards.Count);
        Assert.Contains("is-done", rewards[0].ClassName, StringComparison.Ordinal);
        Assert.Contains("Titre · Éclaireur", rewards[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("is-locked", rewards[1].ClassName, StringComparison.Ordinal);
        Assert.Contains("Objet · Cape", rewards[1].TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void CollectionScreenShowsLoadingThenUnavailableStates()
    {
        var loading = Render<CollectionScreen>(p => p.Add(c => c.Loading, true));
        Assert.Contains("Ouverture du carnet", loading.Find("[role=status]").TextContent, StringComparison.Ordinal);
        var unavailable = Render<CollectionScreen>();
        Assert.Contains("pas encore disponible", unavailable.Find("[role=status]").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void CollectionScreenTabsReflectSelectionAndRaiseChanges()
    {
        var selected = new List<CollectionTab>();
        var collection = Collection("{}");
        var cut = Render<CollectionScreen>(p => p
            .Add(c => c.Collection, collection)
            .Add(c => c.Tab, CollectionTab.Achievements)
            .Add(c => c.TabChanged, EventCallback.Factory.Create<CollectionTab>(this, tab => selected.Add(tab))));

        var tabs = cut.FindAll("[role=tab]");
        Assert.Equal(["false", "true", "false"], tabs.Select(t => t.GetAttribute("aria-selected")));
        Assert.Equal(["-1", "0", "-1"], tabs.Select(t => t.GetAttribute("tabindex")));
        cut.FindAll("[role=tab]")[2].Click();
        cut.FindAll("[role=tab]")[0].Click();
        Assert.Equal([CollectionTab.Records, CollectionTab.Items], selected);
        Assert.Contains("0 / 0 succès obtenus", cut.Find(".journey-context").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void CollectionItemsGroupBySlotAndOnlyOwnedOnesCanBeEquipped()
    {
        var collection = Collection("""
            {"cosmetics":[
              {"id":"c1","slot":"scarf","slotLabel":"Écharpe","name":"Rouge","owned":true,"equipped":true,"color":"#f00"},
              {"id":"c2","slot":"scarf","slotLabel":"Écharpe","name":"Bleue","owned":true,"unseen":true},
              {"id":"c3","slot":"scarf","slotLabel":"Écharpe","name":"Or","hint":"Atteindre le niveau 9"},
              {"id":"c4","slot":"bell","slotLabel":"Clochette","name":"Laiton","owned":true}]}
            """);
        CosmeticItem? equipped = null;
        var cut = Render<CollectionScreen>(p => p
            .Add(c => c.Collection, collection)
            .Add(c => c.OnEquip, EventCallback.Factory.Create<CosmeticItem>(this, item => equipped = item)));

        var headings = cut.FindAll("h3").Select(h => h.TextContent.Trim()).ToArray();
        Assert.Equal(["Écharpe 2/3", "Clochette 1/1"], headings);
        var buttons = cut.FindAll(".journey-tile button");
        Assert.Equal(["true", "false", "false"], buttons.Select(b => b.GetAttribute("aria-pressed")));
        Assert.Contains("Équipé", buttons[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("Nouveau", buttons[1].TextContent, StringComparison.Ordinal);
        var locked = cut.Find(".journey-tile.is-locked");
        Assert.Contains("Verrouillé. Atteindre le niveau 9", locked.TextContent, StringComparison.Ordinal);
        Assert.Empty(locked.QuerySelectorAll("button"));

        buttons[1].Click();
        Assert.Equal("c2", equipped!.Id);
    }

    [Fact]
    public void CollectionBusyStateDisablesEquipButtons()
    {
        var collection = Collection("""{"cosmetics":[{"id":"c1","slot":"s","name":"Rouge","owned":true}]}""");
        var cut = Render<CollectionScreen>(p => p.Add(c => c.Collection, collection).Add(c => c.Busy, true));
        Assert.True(cut.Find(".journey-tile button").HasAttribute("disabled"));
        Assert.Contains("Aucun objet", Render<CollectionScreen>(p => p.Add(c => c.Collection, Collection("{}"))).Markup, StringComparison.Ordinal);
    }

    [Fact]
    public void CollectionAchievementsListUnlockedOnesFirst()
    {
        var collection = Collection("""
            {"achievements":[{"id":"a1","name":"Premier pas","text":"Courir","xp":0},{"id":"a2","name":"Envol","text":"Sauter","xp":50,"unlocked":true}]}
            """);
        var cut = Render<CollectionScreen>(p => p.Add(c => c.Collection, collection).Add(c => c.Tab, CollectionTab.Achievements));
        var rows = cut.FindAll(".journey-achievements li");
        Assert.Equal(["Envol", "Premier pas"], rows.Select(r => r.QuerySelector("strong")!.TextContent));
        Assert.Contains("obtenu · 50 XP", rows[0].TextContent, StringComparison.Ordinal);
        Assert.Contains("à obtenir", rows[1].TextContent, StringComparison.Ordinal);
        Assert.Contains("1 / 2 succès obtenus", cut.Find(".journey-context").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public void TitleScreenDisablesStartUntilReadyAndRaisesItsActions()
    {
        var clicks = new List<string>();
        EventCallback Cb(string name) => EventCallback.Factory.Create(this, () => clicks.Add(name));
        var meta = Meta("""{"missions":[{"id":"a","text":"x","done":true},{"id":"b","text":"y"}],"unseen":2,"profile":{"level":2}}""");

        var waiting = Render<TitleScreen>(p => p.Add(c => c.Meta, meta));
        Assert.True(waiting.Find(".journey-start").HasAttribute("disabled"));
        Assert.Contains("Préparation…", waiting.Find(".journey-start").TextContent, StringComparison.Ordinal);
        Assert.Equal("true", waiting.Find(".journey-start").GetAttribute("aria-busy"));

        var cut = Render<TitleScreen>(p => p
            .Add(c => c.Launch, LaunchState.Ready).Add(c => c.Meta, meta).Add(c => c.StartLabel, "Continuer")
            .Add(c => c.OnStart, Cb("start")).Add(c => c.OnModes, Cb("modes"))
            .Add(c => c.OnMissions, Cb("missions")).Add(c => c.OnCollection, Cb("collection")));
        Assert.False(cut.Find(".journey-start").HasAttribute("disabled"));
        Assert.Contains("Continuer", cut.Find(".journey-start").TextContent, StringComparison.Ordinal);
        Assert.Equal("1/2", cut.Find(".journey-count").TextContent);
        Assert.Equal("2 nouveaux", cut.Find(".journey-new").TextContent);
        Assert.NotEmpty(cut.FindAll(".journey-profile.is-compact"));

        cut.Find(".journey-start").Click();
        cut.FindAll(".journey-secondary").Single(b => b.TextContent.Contains("Choisir", StringComparison.Ordinal)).Click();
        cut.FindAll(".journey-secondary").Single(b => b.TextContent.Contains("Missions", StringComparison.Ordinal)).Click();
        cut.FindAll(".journey-secondary").Single(b => b.TextContent.Contains("Collection", StringComparison.Ordinal)).Click();
        Assert.Equal(["start", "modes", "missions", "collection"], clicks);
    }

    [Theory]
    [InlineData(JourneyMode.Zen, "#hz-i-wind")]
    [InlineData(JourneyMode.Voyage, "#hz-i-book")]
    [InlineData(JourneyMode.Libre, "#hz-i-horizon")]
    public void TitleScreenIconFollowsTheModeAndNotesAreModeSpecific(JourneyMode mode, string icon)
    {
        var cut = Render<TitleScreen>(p => p
            .Add(c => c.Mode, mode).Add(c => c.ContextText, "Contexte").Add(c => c.VoyageNote, "Note du voyage").Add(c => c.Record, "Record : 10"));
        Assert.Equal(icon, cut.Find(".journey-context use").GetAttribute("href"));
        Assert.Equal(mode == JourneyMode.Voyage, cut.FindAll("[role=alert]").Count == 1);
        Assert.Equal("Record : 10", cut.Find(".journey-title-record").TextContent);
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
}
