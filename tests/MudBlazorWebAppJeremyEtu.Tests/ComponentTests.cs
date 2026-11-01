using Bunit;
using MudBlazorWebAppJeremyEtu.Client.Components;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ComponentTests : BunitContext
{
    [Fact]
    public void PageHeaderRendersOptionalPartsAndStaggersTheIntro()
    {
        var full = Render<PageHeader>(parameters => parameters
            .Add(p => p.Title, "Jeux")
            .Add(p => p.Kicker, "Atelier")
            .Add(p => p.Intro, "Quelques jeux.")
            .Add(p => p.HeadingId, "games-title")
            .Add(p => p.Class, "extra"));

        Assert.Contains("extra", full.Find("header").ClassName, StringComparison.Ordinal);
        Assert.Equal("Atelier", full.Find(".page-kicker").TextContent);
        Assert.Equal("games-title", full.Find("h1").Id);
        Assert.Contains("--d: 1", full.Find("h1").GetAttribute("style"), StringComparison.Ordinal);
        Assert.Contains("--d: 2", full.Find(".page-intro").GetAttribute("style"), StringComparison.Ordinal);

        var bare = Render<PageHeader>(parameters => parameters.Add(p => p.Title, "Seul"));
        Assert.Empty(bare.FindAll(".page-kicker"));
        Assert.Empty(bare.FindAll(".page-intro"));
        Assert.Contains("--d: 0", bare.Find("h1").GetAttribute("style"), StringComparison.Ordinal);
    }

    [Fact]
    public void ProjectCardOpensExternalLinksSafelyAndLoadsOnlyTheFirstImageEagerly()
    {
        var external = Render<ProjectCard>(parameters => parameters
            .Add(p => p.Href, "https://example.org")
            .Add(p => p.Title, "Dépôt")
            .Add(p => p.External, true)
            .Add(p => p.Tag, "Code"));
        var link = external.Find("a.rc-card");
        Assert.Equal("_blank", link.GetAttribute("target"));
        Assert.Equal("noreferrer", link.GetAttribute("rel"));
        Assert.Equal("Code", external.Find(".home-card-tag").TextContent);

        var internalCard = Render<ProjectCard>(parameters => parameters
            .Add(p => p.Href, "journey")
            .Add(p => p.Title, "Journey")
            .Add(p => p.Image, "img/previews/journey")
            .Add(p => p.ImageAlt, "Aperçu")
            .Add(p => p.EagerImage, true));
        Assert.Null(internalCard.Find("a.rc-card").GetAttribute("target"));
        var image = internalCard.Find("img");
        Assert.Equal("img/previews/journey.webp", image.GetAttribute("src"));
        Assert.Equal("high", image.GetAttribute("fetchpriority"));
        Assert.Null(image.GetAttribute("loading"));
        Assert.Equal("Ouvrir", internalCard.Find(".home-card-link").TextContent.Trim());

        var lazy = Render<ProjectCard>(parameters => parameters
            .Add(p => p.Href, "x").Add(p => p.Title, "X").Add(p => p.Image, "img/x"));
        Assert.Equal("lazy", lazy.Find("img").GetAttribute("loading"));
    }

    [Fact]
    public void SiteFooterLinksToTheLegalAndContactPages()
    {
        var footer = Render<SiteFooter>();
        var hrefs = footer.FindAll("a").Select(a => a.GetAttribute("href")).ToArray();
        Assert.Equal(["a-propos", "jeux", "projets", "contact", "mentions-legales"], hrefs);
        Assert.Equal("Pied de page", footer.Find("nav").GetAttribute("aria-label"));
    }
}
