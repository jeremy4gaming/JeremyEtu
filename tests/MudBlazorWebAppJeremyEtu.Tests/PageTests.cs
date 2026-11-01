using Bunit;
using Bunit.TestDoubles;
using Microsoft.AspNetCore.Components;
using Microsoft.Extensions.DependencyInjection;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Layout;
using MudBlazorWebAppJeremyEtu.Client.Pages;
using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class PageTests : BunitContext
{
    public PageTests()
    {
        JSInterop.Mode = JSRuntimeMode.Loose;
        Services.AddMudServices();
        Services.AddSingleton<Microsoft.AspNetCore.Components.Infrastructure.ComponentStatePersistenceManager>();
        Services.AddSingleton(provider => provider.GetRequiredService<Microsoft.AspNetCore.Components.Infrastructure.ComponentStatePersistenceManager>().State);
        Services.AddLogging();
    }

    private static RenderFragment PageFragment(Type page) => builder =>
    {
        builder.OpenComponent(0, page);
        builder.CloseComponent();
    };

    [Theory]
    [InlineData(typeof(Home), "Jeux et outils web en Blazor et Three.js.")]
    [InlineData(typeof(Games), "Jeux")]
    [InlineData(typeof(Projects), "Projets")]
    [InlineData(typeof(Contact), "Contact")]
    [InlineData(typeof(About), "Jérémy Boulet")]
    [InlineData(typeof(Legal), "Mentions légales")]
    [InlineData(typeof(NotFound), "Page introuvable")]
    public void EveryPageHasASingleHeadingAndTheSharedFooter(Type page, string heading)
    {
        var cut = Render(PageFragment(page));
        Assert.Equal(heading, cut.Find("h1").TextContent.Trim());
        Assert.Single(cut.FindAll("h1"));
        if (page != typeof(NotFound))
        {
            Assert.NotEmpty(cut.FindAll("nav[aria-label='Pied de page']"));
        }
    }

    [Fact]
    public void GamesListsTheThreeGamesWithTheFirstPreviewLoadedEagerly()
    {
        var cut = Render<Games>();
        var cards = cut.FindAll("a.rc-card");
        Assert.Equal(["journey", "immersive", "echo"], cards.Select(card => card.GetAttribute("href")));
        Assert.Equal(["Jouer", "Jouer", "Ouvrir"], cut.FindAll(".home-card-link").Select(link => link.TextContent.Trim()));
        var images = cut.FindAll("img");
        Assert.Equal("high", images[0].GetAttribute("fetchpriority"));
        Assert.All(images.Skip(1), image => Assert.Equal("lazy", image.GetAttribute("loading")));
        Assert.All(images, image => Assert.False(string.IsNullOrWhiteSpace(image.GetAttribute("alt"))));
    }

    [Fact]
    public void ContactOnlyLinksOutToSocialProfilesSafely()
    {
        var cut = Render<Contact>();
        var links = cut.FindAll("a.rc-card");
        Assert.Equal(2, links.Count);
        Assert.All(links, link =>
        {
            Assert.StartsWith("https://", link.GetAttribute("href"), StringComparison.Ordinal);
            Assert.Equal("_blank", link.GetAttribute("target"));
            Assert.Equal("noreferrer", link.GetAttribute("rel"));
        });
    }

    [Fact]
    public void NotFoundOffersWaysBackToTheSite()
    {
        var cut = Render<NotFound>();
        Assert.Equal("404", cut.Find(".notfound-code").TextContent);
        Assert.Equal("true", cut.Find(".notfound-code").GetAttribute("aria-hidden"));
        var hrefs = cut.FindAll("a").Select(link => link.GetAttribute("href")).ToArray();
        Assert.Contains("/", hrefs);
        Assert.Contains("projets", hrefs);
    }

    [Fact]
    public void LegalPageCoversTheMandatorySections()
    {
        var cut = Render<Legal>();
        var sections = cut.FindAll("h2").Select(h => h.TextContent.Trim()).ToArray();
        Assert.Equal(["Éditeur du site", "Hébergement", "Propriété intellectuelle", "Données personnelles"], sections);
        Assert.Contains("contact", cut.FindAll("a.home-foot-link").Select(a => a.GetAttribute("href")));
    }

    [Fact]
    public void HomeLinksToEveryGameAndTool()
    {
        var hrefs = Render<Home>().FindAll("a").Select(a => a.GetAttribute("href")).ToArray();
        Assert.Contains("journey", hrefs);
        Assert.Contains("immersive", hrefs);
        Assert.Contains("echo", hrefs);
        Assert.Contains("draw", hrefs);
        Assert.Contains("jeux", hrefs);
    }

    [Fact]
    public void AboutOpensTheExternalProfileInANewTabWithoutLeakingTheReferrer()
    {
        var cut = Render<About>();
        var external = cut.Find("a.about-id-link");
        Assert.Equal("_blank", external.GetAttribute("target"));
        Assert.Equal("noreferrer", external.GetAttribute("rel"));
        Assert.Equal(3, cut.FindAll(".about-card").Count);
    }

    [Fact]
    public void NavMenuListsTheFiveSectionsAndAppendsTheExtraClass()
    {
        var cut = Render<NavMenu>(parameters => parameters.Add(p => p.Class, "app-nav-inline"));
        Assert.Equal(["Accueil", "Jeux", "Projets", "À propos", "Contact"], cut.FindAll("a.mud-nav-link").Select(a => a.TextContent.Trim()));
        Assert.Contains("app-nav-inline", cut.Find("nav").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void NavMenuMarksOnlyTheCurrentSectionActive()
    {
        Services.GetRequiredService<BunitNavigationManager>().NavigateTo("jeux/anything");
        var cut = Render<NavMenu>();
        var active = cut.FindAll("a.mud-nav-link.active").Select(a => a.TextContent.Trim());
        Assert.Equal(["Jeux"], active);
    }

    [Fact]
    public void EchoLayoutOnlyWrapsTheBodyInMain()
    {
        var cut = Render<EchoLayout>(parameters => parameters.Add(p => p.Body, (RenderFragment)(b => b.AddMarkupContent(0, "<p id=\"x\">corps</p>"))));
        Assert.Equal("corps", cut.Find("main > #x").TextContent);
        Assert.Empty(cut.FindAll(".app-header"));
    }

    private IRenderedComponent<MainLayout> RenderLayout(string? initialTheme = null, string path = "")
    {
        if (initialTheme is not null)
        {
            Services.AddSingleton<IInitialTheme>(new FixedTheme(initialTheme));
        }
        Services.GetRequiredService<BunitNavigationManager>().NavigateTo(path);
        return Render<MainLayout>(parameters => parameters.Add(p => p.Body, (RenderFragment)(b => b.AddMarkupContent(0, "<p id=\"body\">contenu</p>"))));
    }

    [Fact]
    public void LayoutShowsTheHeaderBrandAndBodyOnStandardPages()
    {
        var cut = RenderLayout();
        Assert.Equal("contenu", cut.Find(".page-content #body").TextContent);
        Assert.Contains("Jeremy Lab", cut.Find(".app-brand").TextContent, StringComparison.Ordinal);
        Assert.Contains("standard-page", cut.Find(".page-content").ClassName, StringComparison.Ordinal);
        Assert.NotEmpty(cut.FindAll(".app-nav-inline"));
        Assert.Equal("Ouvrir le menu de navigation", cut.Find(".app-menu-button").GetAttribute("aria-label"));
    }

    [Theory]
    [InlineData("immersive")]
    [InlineData("journey")]
    [InlineData("journey?level=x")]
    public void ImmersivePagesHideTheChrome(string path)
    {
        var cut = RenderLayout(path: path);
        Assert.Empty(cut.FindAll(".app-header"));
        Assert.Empty(cut.FindAll(".app-drawer"));
        Assert.Contains("immersive-page", cut.Find(".page-content").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void BrandNavigatesHome()
    {
        var cut = RenderLayout(path: "projets");
        cut.Find(".app-brand").Click();
        Assert.EndsWith("/", Services.GetRequiredService<BunitNavigationManager>().Uri, StringComparison.Ordinal);
    }

    [Fact]
    public void ThemeToggleSwitchesModeLabelAndPersistsTheChoice()
    {
        var cut = RenderLayout();
        Assert.Contains("is-dark", cut.Find(".app-shell").ClassName, StringComparison.Ordinal);
        Assert.Equal("Activer le thème clair", cut.Find(".app-header-button").GetAttribute("aria-label"));

        cut.Find(".app-header-button").Click();

        Assert.Contains("is-light", cut.Find(".app-shell").ClassName, StringComparison.Ordinal);
        Assert.Equal("Activer le thème sombre", cut.Find(".app-header-button").GetAttribute("aria-label"));
        Assert.Contains(JSInterop.Invocations, call => call.Identifier == "jlTheme.set" && Equals(call.Arguments[0], "light"));
    }

    [Fact]
    public void ThemeToggleStillWorksWhenStorageIsUnavailable()
    {
        JSInterop.SetupVoid("jlTheme.set", _ => true).SetException(new Microsoft.JSInterop.JSException("blocked"));
        JSInterop.Setup<string?>("jlTheme.get").SetException(new Microsoft.JSInterop.JSException("blocked"));
        var cut = RenderLayout();
        cut.Find(".app-header-button").Click();
        Assert.Contains("is-light", cut.Find(".app-shell").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void ServerKnownLightThemeIsAppliedOnFirstRender()
    {
        var cut = RenderLayout("light");
        Assert.Contains("is-light", cut.Find(".app-shell").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void StoredBrowserThemeOverridesTheDefaultAfterRender()
    {
        JSInterop.Setup<string?>("jlTheme.get").SetResult("light");
        var cut = RenderLayout();
        cut.WaitForAssertion(() => Assert.Contains("is-light", cut.Find(".app-shell").ClassName, StringComparison.Ordinal));
    }

    [Fact]
    public void MenuButtonOpensTheDrawerAndNavigationClosesIt()
    {
        var cut = RenderLayout();
        var menu = cut.Find(".app-menu-button");
        Assert.Equal("false", menu.GetAttribute("aria-expanded"));
        menu.Click();
        Assert.Equal("true", cut.Find(".app-menu-button").GetAttribute("aria-expanded"));

        Services.GetRequiredService<BunitNavigationManager>().NavigateTo("contact");

        cut.WaitForAssertion(() => Assert.Equal("false", cut.Find(".app-menu-button").GetAttribute("aria-expanded")));
    }

    [Fact]
    public void MenuOpenedBeforeBlazorStartedIsReopenedOnceTheLayoutIsInteractive()
    {
        JSInterop.Setup<bool>("jlNav.consumeOpenIntent").SetResult(true);

        var cut = RenderLayout();

        cut.WaitForAssertion(() => Assert.Equal("true", cut.Find(".app-menu-button").GetAttribute("aria-expanded")));
        Assert.Contains("mud-drawer--open", cut.Find(".app-drawer").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void InternalNavigationReplaysTheIntroAnimation()
    {
        var cut = RenderLayout();
        cut.WaitForAssertion(() => Assert.NotEmpty(cut.FindAll(".page-content")));

        Services.GetRequiredService<BunitNavigationManager>().NavigateTo("jeux");

        cut.WaitForAssertion(() =>
            Assert.Contains(JSInterop.Invocations, invocation => invocation.Identifier == "jlIntro.replay"));
    }

    private sealed class FixedTheme(string theme) : IInitialTheme
    {
        public string? GetTheme() => theme;
    }
}
