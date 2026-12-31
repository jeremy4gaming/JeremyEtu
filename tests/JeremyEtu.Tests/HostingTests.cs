using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using JeremyEtu.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace JeremyEtu.Tests;

/// <summary>What the server sends around the pages: headers, caches, redirections and what Blazor needs on its three pages.</summary>
public sealed partial class HostingTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private Task<HttpResponseMessage> GetAsync(string path) => fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
    private Task<string> ReadAsync(string path) => fixture.Client.GetStringAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
    private static string PolicyOf(HttpResponseMessage response) => Assert.Single(response.Headers.GetValues("Content-Security-Policy"));

    [Theory]
    [InlineData("/journey", "journey")]
    [InlineData("/immersive", "immersive")]
    [InlineData("/draw", "draw")]
    public async Task AnInteractivePageIsDrawnByTheServerAndAnnouncesItsScripts(string path, string script)
    {
        var html = await ReadAsync(path);
        var head = html[..html.IndexOf("</head>", StringComparison.Ordinal)];

        // The component only asks for its script once Blazor is ready: the browser is told before.
        var announced = PreloadPattern().Matches(head);
        Assert.StartsWith($"/dist/{script}.", announced[0].Groups["url"].Value, StringComparison.Ordinal);
        Assert.Contains("_framework/blazor.web", html, StringComparison.Ordinal);
        Assert.Contains("\"type\":\"auto\"", html, StringComparison.Ordinal);

        var map = ImportMapPattern().Match(html);
        Assert.True(map.Success, "Blazor's import map is missing.");
        var imports = JsonElement.Parse(map.Groups["map"].Value).GetProperty("imports").EnumerateObject().ToArray();
        Assert.Contains(imports, entry => entry.Name.EndsWith($"dist/{script}.js", StringComparison.Ordinal));
        Assert.All(imports, entry => Assert.DoesNotContain("://", entry.Value.GetString(), StringComparison.Ordinal));

        // The map comes first: a script that is already in the cache looks at it at once for the code that it shares.
        Assert.InRange(map.Index, 0, announced[0].Index);
        // A script loaded in advance is only used with the hash that the map gives it. .NET gives none before the publication.
        var hashes = JsonElement.Parse(map.Groups["map"].Value).GetProperty("integrity");
        Assert.All(announced, link => Assert.Equal(
            hashes.TryGetProperty($".{link.Groups["url"].Value}", out var hash) ? hash.GetString() : "",
            WebUtility.HtmlDecode(link.Groups["hash"].Value)));
    }

    /// <summary>Blazor takes a part of them on the second visit only: an island that takes all on the first one opens without a network.</summary>
    [Fact]
    public async Task AnInteractivePageNamesWhatItsNextVisitNeeds()
    {
        var files = NextVisitPattern().Match(await ReadAsync("/draw")).Groups["files"].Value.Split(' ');
        var names = files.Select(file => FrameworkFilePattern().Match(file).Groups["name"].Value).ToArray();
        Assert.Superset(new HashSet<string>(["dotnet", "dotnet.native", "dotnet.runtime", "JeremyEtu.Client", "resource-collection"]), names.ToHashSet());
        Assert.DoesNotContain(names, name => name.StartsWith("blazor", StringComparison.Ordinal));
        foreach (var file in files)
        {
            using var response = await GetAsync(file);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        Assert.DoesNotContain("data-next-visit", await ReadAsync("/"), StringComparison.Ordinal);
    }

    /// <summary>The menu of the game can be read before its engine starts; the worker finds all the courses in the list.</summary>
    [Fact]
    public async Task ImmersiveArrivesWithItsCourses()
    {
        var html = await ReadAsync("/immersive");
        Assert.Contains("<h2>Nebula Run</h2>", html, StringComparison.Ordinal);
        var files = NextVisitPattern().Match(html).Groups["files"].Value.Split(' ');
        Assert.Equal("/api/immersive/levels", files[^1]);
        Assert.EndsWith(".js", Assert.Single(files, file => file.StartsWith("/dist/", StringComparison.Ordinal)), StringComparison.Ordinal);
    }

    /// <summary>Without these elements, Blazor would write its own messages, in English and over the whole game.</summary>
    [Fact]
    public async Task ABrokenOrLostIslandSaysSoInThePage()
    {
        var html = await ReadAsync("/immersive");
        Assert.Contains("id=\"blazor-error-ui\"", html, StringComparison.Ordinal);
        Assert.Contains("id=\"components-reconnect-modal\"", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/journey", "journey")]
    [InlineData("/immersive", "immersive")]
    public async Task AGameBringsItsOwnStyleAndTheCodeItShares(string path, string style)
    {
        var html = await ReadAsync(path);
        Assert.Matches($"""<link rel="stylesheet" href="/dist/styles/{style}\.[^"]*css" />""", html);
        Assert.Matches("""<link rel="modulepreload" href="/dist/chunks/[^"]*js" """, html);
        Assert.DoesNotContain("dist/styles/site.", html, StringComparison.Ordinal);
        Assert.DoesNotMatch("""\.(gz|br|zst)" fetchpriority""", html);
        Assert.Contains("<html lang=\"fr\" data-theme=\"dark\">", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/", "accueil")]
    [InlineData("/a-propos", "accueil")]
    [InlineData("/echo", "echo")]
    [InlineData("/sous-le-capot", "capot")]
    [InlineData("/journey", "horizons")]
    [InlineData("/immersive", "immersive")]
    [InlineData("/draw", "atelier")]
    public async Task ASharedLinkShowsThePictureOfItsPageOnAnySite(string path, string image)
    {
        var html = await ReadAsync(path);
        Assert.Contains($"<meta property=\"og:image\" content=\"https://jeremyetu.azurewebsites.net/share/{image}.jpg\"", html, StringComparison.Ordinal);
        Assert.Contains($"<link rel=\"canonical\" href=\"https://jeremyetu.azurewebsites.net{path}\"", html, StringComparison.Ordinal);

        using var picture = await GetAsync($"/share/{image}.jpg");
        Assert.Equal("image/jpeg", picture.Content.Headers.ContentType?.MediaType);
        Assert.Equal("cross-origin", Assert.Single(picture.Headers.GetValues("Cross-Origin-Resource-Policy")));
    }

    [Fact]
    public async Task ANewVersionOfTheSiteIsANewServiceWorker()
    {
        using var response = await GetAsync("/sw.js");
        Assert.Equal("text/javascript", response.Content.Headers.ContentType?.MediaType);
        Assert.True(response.Headers.CacheControl?.NoCache);
        var code = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.StartsWith($"const REVISION='{BuildInfo.Revision}';", code, StringComparison.Ordinal);
        Assert.Contains("/hors-ligne", code, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/home", "/")]
    [InlineData("/jeux", "/")]
    [InlineData("/projets", "/")]
    [InlineData("/contact", "/a-propos#contact")]
    [InlineData("/demo", "/sous-le-capot")]
    public async Task AnOldAddressLeadsToTheNewOneForGood(string from, string to)
    {
        using var client = fixture.Factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        using var response = await client.GetAsync(new Uri(from, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal((HttpStatusCode.MovedPermanently, to), (response.StatusCode, response.Headers.Location?.OriginalString));
    }

    [Theory]
    [InlineData("/Scripts/journey/assets.ts")]
    [InlineData("/Scripts/journey/Assets.js")]
    [InlineData("/Pages/Journey/Journey.razor.js")]
    public async Task SourcesAreNotPublished(string path)
    {
        using var response = await GetAsync(path);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/dist/styles/site.css")]
    [InlineData("/dist/styles/journey.css")]
    [InlineData("/dist/site.js")]
    [InlineData("/dist/journey.js")]
    [InlineData("/_framework/blazor.web.js")]
    public async Task AFileThatDidNotChangeIsNotSentTwice(string path)
    {
        using var response = await GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(response.Headers.ETag);
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.IfNoneMatch.Add(response.Headers.ETag);
        using var again = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotModified, again.StatusCode);
    }

    [Fact]
    public async Task AFileNamedAfterItsContentIsKeptForGood()
    {
        // While developing, .NET asks for every file again unless told otherwise.
        using var factory = fixture.Factory.WithWebHostBuilder(builder => builder.UseSetting("EnableStaticAssetsDevelopmentCaching", "true"));
        using var client = factory.CreateClient();
        var html = await client.GetStringAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        var addresses = NamedFilePattern().Matches(html).Select(match => match.Groups["address"].Value).Distinct(StringComparer.Ordinal).ToArray();
        Assert.True(addresses.Length > 10);
        foreach (var address in addresses)
        {
            using var response = await client.GetAsync(new Uri(address, UriKind.Relative), HttpCompletionOption.ResponseHeadersRead, TestContext.Current.CancellationToken);
            var cache = response.Headers.CacheControl?.ToString() ?? "";
            Assert.True(cache.Contains("max-age=31536000", StringComparison.Ordinal) && cache.Contains("immutable", StringComparison.Ordinal), $"{address}: {cache}");
        }
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/journey")]
    [InlineData("/api/immersive/levels")]
    [InlineData("/dist/styles/site.css")]
    [InlineData("/api/unknown-api")]
    public async Task EveryResponseCarriesTheSecurityHeaders(string path)
    {
        using var response = await GetAsync(path);
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
        Assert.Equal("DENY", Assert.Single(response.Headers.GetValues("X-Frame-Options")));
        Assert.Equal("strict-origin-when-cross-origin", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
        Assert.Equal("same-origin", Assert.Single(response.Headers.GetValues("Cross-Origin-Opener-Policy")));
        Assert.Equal("require-corp", Assert.Single(response.Headers.GetValues("Cross-Origin-Embedder-Policy")));
        Assert.Equal("same-origin", Assert.Single(response.Headers.GetValues("Cross-Origin-Resource-Policy")));
        Assert.Contains("microphone=()", Assert.Single(response.Headers.GetValues("Permissions-Policy")), StringComparison.Ordinal);
        Assert.Contains("frame-ancestors 'none'", PolicyOf(response), StringComparison.Ordinal);
        Assert.DoesNotContain("://", PolicyOf(response), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AContentPageOnlyRunsTheFilesOfTheSite()
    {
        using var response = await GetAsync("/");
        var policy = PolicyOf(response);
        Assert.Contains("default-src 'none'; script-src 'self'; style-src 'self' 'sha256-", policy, StringComparison.Ordinal);
        Assert.Contains("require-trusted-types-for 'script'", policy, StringComparison.Ordinal);
        Assert.DoesNotContain("unsafe", policy, StringComparison.Ordinal);
        Assert.DoesNotContain("nonce", policy, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EveryInlineScriptOfAnInteractivePageCarriesTheNonceOfItsResponse()
    {
        using var first = await GetAsync("/immersive");
        using var second = await GetAsync("/immersive");
        var nonce = NoncePattern().Match(PolicyOf(first)).Groups["nonce"].Value;
        Assert.NotEmpty(nonce);
        Assert.DoesNotContain(nonce, PolicyOf(second), StringComparison.Ordinal);
        // Blazor writes style attributes, and nothing else is allowed inline.
        Assert.Equal("style-src-attr 'unsafe-inline'", Assert.Single(PolicyOf(first).Split("; "), rule => rule.Contains("unsafe-inline", StringComparison.Ordinal)));

        var scripts = InlineScriptPattern().Matches(await first.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.NotEmpty(scripts);
        Assert.All(scripts, script => Assert.Contains($"nonce=\"{nonce}\"", WebUtility.HtmlDecode(script.Value), StringComparison.Ordinal));
    }

    /// <summary>A page kept in memory opens at once with the back button. "no-store" or a cookie would forbid it.</summary>
    [Theory]
    [InlineData("/")]
    [InlineData("/immersive")]
    public async Task APageCanBeKeptInMemoryAndIsAskedAgainAtEachVisit(string path)
    {
        using var response = await GetAsync(path);
        Assert.Equal("no-cache", response.Headers.CacheControl?.ToString());
        Assert.False(response.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task ContentPagesTellTheBrowserWhatToPrepare()
    {
        using var page = await GetAsync("/");
        var address = Assert.Single(page.Headers.GetValues("Speculation-Rules")).Trim('"');
        using var rules = await GetAsync(address);
        Assert.Equal("application/speculationrules+json", rules.Content.Headers.ContentType?.MediaType);
        var content = JsonElement.Parse(await rules.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        // Drawing the page of a game in advance would start its engine: it is only downloaded.
        Assert.Contains("/journey", content.GetProperty("prerender")[0].GetProperty("where").ToString(), StringComparison.Ordinal);
        Assert.Contains("/journey", content.GetProperty("prefetch")[0].GetProperty("where").ToString(), StringComparison.Ordinal);

        using var game = await GetAsync("/journey");
        Assert.False(game.Headers.Contains("Speculation-Rules"));
    }

    [Fact]
    public async Task UnknownApiRoutesAreNotRewrittenToHtml()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/unknown-api");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.DoesNotContain("Page introuvable", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken), StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheErrorPageDoesNotNeedBlazor()
    {
        var html = await ReadAsync("/Error");
        Assert.Contains("La page n’a pas pu s’afficher.", html, StringComparison.Ordinal);
        Assert.DoesNotContain("_framework", html, StringComparison.Ordinal);
    }

    [GeneratedRegex("""<link rel="modulepreload" href="(?<url>[^"]*\.js)"(?: integrity="(?<hash>[^"]*)")? """)]
    private static partial Regex PreloadPattern();

    [GeneratedRegex("<script type=\"importmap\"[^>]*>(?<map>.*?)</script>", RegexOptions.Singleline)]
    private static partial Regex ImportMapPattern();

    [GeneratedRegex("<script(?![^>]*\\ssrc=)[^>]*>")]
    private static partial Regex InlineScriptPattern();

    [GeneratedRegex("(?:src|href|poster)=\"(?<address>/(?:dist|img|video)/[^\"]+)\"")]
    private static partial Regex NamedFilePattern();

    [GeneratedRegex("data-next-visit=\"(?<files>[^\"]+)\"")]
    private static partial Regex NextVisitPattern();

    [GeneratedRegex("^/_framework/(?<name>.+)\\.[\\w-]+\\.(?:js|wasm)$")]
    private static partial Regex FrameworkFilePattern();

    [GeneratedRegex("'nonce-(?<nonce>[^']+)'")]
    private static partial Regex NoncePattern();
}
