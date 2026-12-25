using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Xml.Linq;
using AngleSharp.Dom;
using AngleSharp.Html.Dom;
using AngleSharp.Html.Parser;
using JeremyEtu.Components;

namespace JeremyEtu.Tests;

/// <summary>The pages without Blazor, as a browser receives them.</summary>
public sealed class ContentPageTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private static readonly string[] Pages = ["/", "/echo", "/projets", "/sous-le-capot", "/a-propos", "/mentions-legales"];
    private static readonly string[] Games = ["/journey", "/immersive", "/draw"];
    private static readonly string[] Addresses = ["href", "src", "poster"];

    public static TheoryData<string> EveryPage => [.. Pages];
    public static TheoryData<string> EveryText => [.. Pages, .. Games, "/hors-ligne"];

    private async Task<IHtmlDocument> OpenAsync(string path, string? cookie = null, HttpStatusCode expected = HttpStatusCode.OK)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        if (cookie is not null) request.Headers.Add("Cookie", cookie);
        using var response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken).ConfigureAwait(true);
        Assert.Equal(expected, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken).ConfigureAwait(true);
        return await new HtmlParser().ParseDocumentAsync(html, TestContext.Current.CancellationToken).ConfigureAwait(true);
    }

    private static void AssertLeadsTo(IParentNode part, params string[] addresses)
    {
        var hrefs = part.QuerySelectorAll("a").Select(link => link.GetAttribute("href")).ToArray();
        Assert.All(addresses, address => Assert.Contains(address, hrefs));
    }

    [Theory]
    [MemberData(nameof(EveryPage))]
    public async Task APageIsPlainHtmlWithOneHeadingAndItsLandmarks(string path)
    {
        var page = await OpenAsync(path);

        Assert.Single(page.QuerySelectorAll("h1"));
        Assert.EndsWith("Jeremy Lab", page.Title, StringComparison.Ordinal);
        Assert.InRange(page.QuerySelector("meta[name=description]")!.GetAttribute("content")!.Length, 50, 200);
        Assert.Equal($"{path}#contenu", page.QuerySelector("a.skip")!.GetAttribute("href"));
        Assert.NotNull(page.QuerySelector("main#contenu"));
        Assert.NotNull(page.QuerySelector("footer nav[aria-label='Pied de page']"));

        // Neither Blazor nor anything that the Content-Security-Policy of these pages would refuse.
        var scripts = page.Scripts.Where(script => script.Type != "application/ld+json");
        Assert.DoesNotContain(scripts, script => script.Source is null || script.Source.Contains("_framework", StringComparison.Ordinal));
        Assert.Empty(page.QuerySelectorAll("main [style], [onclick]"));
        Assert.Equal(PageTransition.Css, Assert.Single(page.QuerySelectorAll("style")).TextContent);
    }

    [Theory]
    [MemberData(nameof(EveryPage))]
    public async Task HeadingsFollowEachOtherWithoutAGap(string path)
    {
        var levels = (await OpenAsync(path)).QuerySelectorAll("main :is(h1, h2, h3, h4)").Select(heading => heading.TagName[1] - '0').ToArray();
        Assert.Equal(1, levels[0]);
        Assert.All(levels.Zip(levels.Skip(1)), pair => Assert.True(pair.Second <= pair.First + 1, $"h{pair.First} then h{pair.Second}"));
    }

    /// <summary>A no-break space (⌥ Espace on a Mac): no line starts with « : », nor ends with an opening quote.</summary>
    [Theory]
    [MemberData(nameof(EveryText))]
    public async Task ThePunctuationStaysOnTheLineOfItsWord(string path)
    {
        var page = await OpenAsync(path);
        foreach (var code in page.QuerySelectorAll("pre, code, script, style").ToArray()) code.Remove();
        Assert.DoesNotMatch("[ \n][:;!?»%]|«[ \n]", page.Body!.TextContent);
    }

    /// <summary>Every link, picture, video, font, script and style of every page, with the part of the page that a link aims at.</summary>
    [Fact]
    public async Task NothingLeadsNowhere()
    {
        var pages = new Dictionary<string, IHtmlDocument>(StringComparer.Ordinal);
        foreach (var path in Pages) pages[path] = await OpenAsync(path);

        foreach (var address in pages.Values.SelectMany(AddressesOf).Distinct(StringComparer.Ordinal))
        {
            Assert.True(await AnswersAsync(address), address);
            if (address.Split('#') is [var path, var part] && pages.TryGetValue(path, out var page))
            {
                Assert.True(page.GetElementById(part) is not null, address);
            }
        }
    }

    /// <summary>The addresses of a page inside this site: the other sites are not ours to test.</summary>
    private static IEnumerable<string> AddressesOf(IHtmlDocument page)
    {
        var elements = page.QuerySelectorAll("a, link, script, img, video, source");
        var pictures = elements.Select(element => element.GetAttribute("srcset")).OfType<string>().SelectMany(set => set.Split(',')).Select(entry => entry.Trim().Split(' ')[0]);
        return elements.SelectMany(element => Addresses.Select(element.GetAttribute)).OfType<string>().Concat(pictures)
            .Where(address => !address.StartsWith("https://", StringComparison.Ordinal));
    }

    private async Task<bool> AnswersAsync(string address)
    {
        Assert.StartsWith("/", address, StringComparison.Ordinal);
        using var response = await fixture.Client.GetAsync(new Uri(address, UriKind.Relative), HttpCompletionOption.ResponseHeadersRead, TestContext.Current.CancellationToken).ConfigureAwait(true);
        return response.IsSuccessStatusCode;
    }

    [Theory]
    [MemberData(nameof(EveryPage))]
    public async Task PicturesAreDescribedAndKeepTheirPlace(string path)
    {
        var page = await OpenAsync(path);
        Assert.All(page.QuerySelectorAll("img, video"), picture =>
        {
            Assert.False(string.IsNullOrWhiteSpace(picture.GetAttribute("alt") ?? picture.GetAttribute("aria-label")));
            Assert.True(int.Parse(picture.GetAttribute("width")!, System.Globalization.CultureInfo.InvariantCulture) > 0);
            Assert.True(int.Parse(picture.GetAttribute("height")!, System.Globalization.CultureInfo.InvariantCulture) > 0);
        });
        Assert.All(page.QuerySelectorAll("svg:not(svg svg)"), drawing => Assert.True(drawing.GetAttribute("aria-hidden") == "true" || drawing.HasAttribute("aria-label")));
        // At most one picture asks to come before the others.
        Assert.InRange(page.QuerySelectorAll("img[fetchpriority=high]").Length, 0, 1);
    }

    [Theory]
    [MemberData(nameof(EveryPage))]
    public async Task LinksToOtherSitesOpenInANewTabWithoutTellingWhereTheyComeFrom(string path)
    {
        var page = await OpenAsync(path);
        Assert.All(page.QuerySelectorAll("a[href^='https://']"), link =>
            Assert.Equal(("_blank", "noreferrer"), (link.GetAttribute("target"), link.GetAttribute("rel"))));
    }

    [Theory]
    [InlineData("/echo", "Echo")]
    [InlineData("/projets", "Projets")]
    [InlineData("/sous-le-capot", "Sous le capot")]
    [InlineData("/a-propos", "À propos")]
    public async Task TheMenusMarkThePageOnScreen(string path, string name)
    {
        var page = await OpenAsync(path);
        // In the header, in the menu of the small screens and at the bottom.
        Assert.Equal([name, name, name], page.QuerySelectorAll("nav a[aria-current=page]").Select(link => link.TextContent));
        Assert.Equal("menu", page.QuerySelector(".menu-button")!.GetAttribute("popovertarget"));
        Assert.True(page.GetElementById("menu")!.HasAttribute("popover"));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("jl-theme=light", "light")]
    [InlineData("jl-theme=dark", "dark")]
    [InlineData("jl-theme=\"><script>", null)]
    public async Task TheChosenThemeIsInTheFirstPaint(string? cookie, string? theme) =>
        Assert.Equal(theme, (await OpenAsync("/", cookie)).DocumentElement.GetAttribute("data-theme"));

    [Fact]
    public async Task TheHomePageLeadsToEveryGameAndTool()
    {
        var page = await OpenAsync("/");
        AssertLeadsTo(page.QuerySelector("main")!, "/echo", "/projets", "/journey", "/immersive", "/draw", "/a-propos", "/sous-le-capot");
    }

    [Fact]
    public async Task TheFilmIsSilentAndOnlyStartsWithItsScript()
    {
        var film = (await OpenAsync("/")).QuerySelector("[data-reel]")!;
        Assert.All(film.QuerySelectorAll("video"), video =>
        {
            Assert.True(video.HasAttribute("muted"));
            Assert.True(video.HasAttribute("playsinline"));
            Assert.False(video.HasAttribute("autoplay"));
            Assert.Equal("none", video.GetAttribute("preload"));
            // The lighter format comes first; the other one is for the browsers that cannot read it.
            Assert.Collection(video.QuerySelectorAll("source").Select(source => source.GetAttribute("type")),
                type => Assert.StartsWith("video/mp4; codecs=av01.", type, StringComparison.Ordinal),
                type => Assert.Equal("video/mp4", type));
        });
        Assert.Equal(film.QuerySelectorAll("[data-reel-clip]").Length, film.QuerySelectorAll("[data-reel-name]").Length);
        Assert.Equal("Mettre le film en pause", film.QuerySelector("[data-reel-pause]")!.GetAttribute("aria-label"));
    }

    [Fact]
    public async Task EchoSaysThatItIsNotOutYetAndThatItsPicturesAreConcepts()
    {
        var page = await OpenAsync("/echo");
        Assert.Contains("En développement", page.QuerySelector(".page-head")!.TextContent, StringComparison.Ordinal);
        Assert.StartsWith("https://jeremy4gaming.itch.io", page.QuerySelector(".page-head a.button")!.GetAttribute("href"), StringComparison.Ordinal);
        Assert.All(page.QuerySelectorAll("figure"), figure => Assert.Contains("mage de concept", figure.QuerySelector("figcaption")!.TextContent, StringComparison.Ordinal));
        Assert.DoesNotContain("gratuit", page.Body!.TextContent, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task TheLegalPageCoversTheMandatorySections() =>
        Assert.Equal(["Éditeur du site", "Hébergement", "Propriété intellectuelle", "Données personnelles"],
            (await OpenAsync("/mentions-legales")).QuerySelectorAll("h2").Select(heading => heading.TextContent.Trim()));

    [Fact]
    public async Task TheSearchEnginesKnowEveryPageAndWhoIsBehindThem()
    {
        var map = XDocument.Parse(await fixture.Client.GetStringAsync(new Uri("/sitemap.xml", UriKind.Relative), TestContext.Current.CancellationToken));
        var listed = map.Descendants().Where(element => element.Name.LocalName == "loc").Select(element => new Uri(element.Value).AbsolutePath);
        Assert.Equal(new HashSet<string>([.. Pages, .. Games], StringComparer.Ordinal), listed.ToHashSet(StringComparer.Ordinal));

        var page = await OpenAsync("/a-propos");
        var person = JsonElement.Parse(page.QuerySelector("script[type='application/ld+json']")!.TextContent).GetProperty("mainEntity");
        Assert.Equal(page.QuerySelector("h1")!.TextContent, person.GetProperty("name").GetString());
        var accounts = person.GetProperty("sameAs").EnumerateArray().Select(account => account.GetString()!).ToArray();
        var echo = await OpenAsync("/echo");
        Assert.All(accounts, account => Assert.NotNull(page.QuerySelector($"a[href='{account}']") ?? echo.QuerySelector($"a[href='{account}']")));
    }

    [Fact]
    public async Task TheOfflinePageOnlyShowsTheLinksThatItsScriptFindsOnTheDevice()
    {
        var page = await OpenAsync("/hors-ligne");
        Assert.Equal("noindex", page.QuerySelector("meta[name=robots]")!.GetAttribute("content"));
        // The browser shows it in place of the page that was asked for: an empty address asks for that page again.
        Assert.Equal("", page.QuerySelector(".page-head a.button")!.GetAttribute("href"));
        var kept = page.QuerySelector("[data-kept]")!;
        Assert.True(kept.HasAttribute("hidden"));
        Assert.All(kept.QuerySelectorAll("a"), link => Assert.True(link.HasAttribute("hidden")));
        AssertLeadsTo(kept, "/", "/journey", "/immersive", "/draw", "/sous-le-capot");
    }

    [Fact]
    public async Task AnUnknownAddressLeadsBackToTheSite()
    {
        var page = await OpenAsync("/unknown-page", expected: HttpStatusCode.NotFound);
        Assert.Equal("Page introuvable", page.QuerySelector("h1")!.TextContent);
        AssertLeadsTo(page.QuerySelector("main")!, "/", "/projets");
        Assert.Equal("noindex", page.QuerySelector("meta[name=robots]")!.GetAttribute("content"));
    }
}
