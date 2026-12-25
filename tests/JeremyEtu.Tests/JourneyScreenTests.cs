using AngleSharp.Dom;
using Bunit;
using JeremyEtu.Client.Islands.Journey.Models;
using JeremyEtu.Client.Islands.Journey.Screens;

namespace JeremyEtu.Tests;

/// <summary>What the panels of Horizons show of the messages of the engine.</summary>
public sealed class JourneyScreenTests : BunitContext
{
    // ------------------------------------------------------------------ notebook
    [Fact]
    public void AMissionTellsHowFarItIsAndWhatItGives()
    {
        var missions = Notebook(JourneyMessages.Collection).FindAll(".journey-missions li");
        Assert.Equal("Au fil des voyages Encaisser ×3 dans chaque horizon 2 sur 4 · +250 XP · Poussière d’étoiles", missions[0].Words);
        Assert.Equal("transform:scaleX(0.5)", missions[0].QuerySelector(".journey-gauge i")!.GetAttribute("style"));
        Assert.EndsWith("Indice : Charge à fond depuis le passage haut, puis tourne tôt.", missions[1].Words, StringComparison.Ordinal);
        Assert.StartsWith("En une descente · écho", missions[2].Words, StringComparison.Ordinal);
    }

    [Fact]
    public void OnlyTheItemsOfThePlayerCanBeWorn()
    {
        var cut = Notebook(JourneyMessages.Collection);
        Assert.Equal(["Écharpes", "Planches", "Traînées", "Tenues"], cut.FindAll(".journey-items").Select(items => items.PreviousElementSibling!.Words));
        var items = cut.FindAll(".journey-items button");
        Assert.Equal(("true", "Couleur du paysage Équipé"), (items[0].GetAttribute("aria-pressed"), items[0].Words));
        Assert.Equal(("false", "Fil d’aube Équiper Nouveau"), (items[1].GetAttribute("aria-pressed"), items[1].Words));
        Assert.Equal("--item:#f7c9a0", items[1].ParentElement!.GetAttribute("style"));
        Assert.Equal((true, "Indigo Atteindre le niveau 6."), (items[4].HasAttribute("disabled"), items[4].Words));
        Assert.Equal(8, items.Count(item => !item.HasAttribute("disabled")));
    }

    [Fact]
    public void TheAchievementsOfThePlayerComeFirst()
    {
        var achievements = Notebook(JourneyMessages.Collection).FindAll(".journey-achievements li");
        Assert.Equal(29, achievements.Count);
        Assert.All(achievements.Take(6), achievement => Assert.EndsWith(" obtenu", achievement.Words, StringComparison.Ordinal));
        Assert.DoesNotContain(achievements.Skip(6), achievement => achievement.Words.EndsWith("obtenu", StringComparison.Ordinal));
    }

    [Fact]
    public void TheRecordsShowOnlyWhatHasBegun()
    {
        var cut = Notebook(JourneyMessages.Collection);
        Assert.Equal("L’aube des dunes Argent 8 640 points · 2 100 m · 2:11 · ×4 · Double salto arrière", cut.Find(".journey-records li").Words);
        Assert.Equal(["Bronze 2 000", "Argent 8 000", "Or 50 000", "Horizon 180 000"], cut.FindAll(".journey-medals li").Select(part => part.Words));
        var totals = cut.FindAll("dl div").Select(part => part.Words).ToArray();
        Assert.Equal(["Courses en Libre 2", "Meilleur score 8 640", "Plus longue course 2:11", "Temps face à la tempête 3:09"], totals[..4]);
        Assert.DoesNotContain(totals, total => total.StartsWith("Passages au ras", StringComparison.Ordinal));

        var none = JourneyMessages.Collection with { Records = [], Lifetime = new(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0) };
        cut = Notebook(none);
        Assert.Contains("Aucun record pour l’instant", cut.Markup, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll("dl"));
    }

    [Fact]
    public void AfterTheLastLevelEachThousandGivesAStar()
    {
        var collection = JourneyMessages.Collection;
        var rewards = collection.StarRewards.Select(reward => reward with { Reached = reward.Stars <= 7 }).ToArray();
        var cut = Notebook(collection with { Stars = 7, StarRewards = rewards }, new(50, 0, 0, 7, "Légende"));
        Assert.Equal("Niveau 50 Légende 7 étoiles", cut.Find(".journey-level p").Words);
        Assert.Equal("transform:scaleX(1)", cut.Find(".journey-level .journey-gauge i").GetAttribute("style"));
        Assert.StartsWith("Niveau maximal", cut.Find(".journey-level small").Words, StringComparison.Ordinal);
        var stars = cut.FindAll(".journey-achievements")[1].Children;
        Assert.Equal(("is-done", "Voie lactée Objet obtenu"), (stars[0].ClassName, stars[0].Words));
        Assert.Equal(("", "Astre errant Titre 10 étoiles"), (stars[1].ClassName, stars[1].Words));
    }

    // ------------------------------------------------------------------ settings
    [Fact]
    public void AVolumeStaysBetweenItsLimits()
    {
        List<JourneySettingsPatch> patches = [];
        var cut = Render<SettingsPanel>(p => p.Add(c => c.Settings, JourneyMessages.Settings with { Sound = true }).Add(c => c.OnChange, patches.Add));
        Assert.Equal(["80", "60", "40", "20"], cut.FindAll("input[type=range]").Select(volume => volume.GetAttribute("value")));
        cut.FindAll("input[type=range]")[1].Input("155");
        cut.FindAll("input[type=range]")[1].Input("fort");
        Assert.Equal([new() { Volumes = new() { Music = 100 } }], patches);
    }

    private IRenderedComponent<Notebook> Notebook(CollectionView collection, PlayerProfile? profile = null)
    {
        var progress = JourneyMessages.LaterVisit.Progress;
        return Render<Notebook>(p => p.Add(c => c.Progress, progress with { Profile = profile ?? progress.Profile }).Add(c => c.Collection, collection));
    }

}
