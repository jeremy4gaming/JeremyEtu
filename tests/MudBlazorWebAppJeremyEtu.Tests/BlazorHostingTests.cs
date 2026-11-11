using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed partial class BlazorHostingTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    [Theory]
    [InlineData("/")]
    [InlineData("/a-propos")]
    [InlineData("/draw")]
    [InlineData("/immersive")]
    [InlineData("/journey")]
    [InlineData("/echo")]
    public async Task PagesPrerenderWithAFingerprintingImportMapAndNoExternalDependencies(string path)
    {
        using var response = await fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        var start = html.IndexOf("<script type=\"importmap\"", StringComparison.Ordinal);
        Assert.True(start >= 0, "Blazor's native import map is missing.");
        var contentStart = html.IndexOf('>', start, StringComparison.Ordinal) + 1;
        var contentEnd = html.IndexOf("</script>", contentStart, StringComparison.Ordinal);
        using var document = JsonDocument.Parse(html[contentStart..contentEnd]);
        var imports = document.RootElement.GetProperty("imports").EnumerateObject().ToDictionary(entry => entry.Name, entry => entry.Value.GetString()!);
        Assert.All(imports.Values, url => Assert.DoesNotContain("://", url, StringComparison.Ordinal));
        Assert.Contains(imports, entry => entry.Key.EndsWith("dist/journey.js", StringComparison.Ordinal));
        Assert.DoesNotContain(imports.Keys, key => key is "three" or "@microsoft/signalr");
    }

    [Fact]
    public async Task LayoutLoadsTheBundledDrawerScriptFromDist()
    {
        using var response = await fixture.Client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Matches("<script src=\"[^\"]*dist/app[^\"]*\\.js\"", html);
        Assert.DoesNotContain("js/app.js", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/Scripts/journey/Assets.js")]
    [InlineData("/js/journey/Assets.js")]
    [InlineData("/Pages/Journey/Journey.razor.js")]
    public async Task JavaScriptSourcesAreNotPublished(string path)
    {
        using var response = await fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/css/App.css")]
    [InlineData("/css/Journey.css")]
    [InlineData("/dist/draw.js")]
    [InlineData("/dist/immersive.js")]
    [InlineData("/dist/journey.js")]
    [InlineData("/dist/echo.js")]
    [InlineData("/dist/echo-standalone.js")]
    [InlineData("/css/Echo.css")]
    [InlineData("/echo/game.html")]
    [InlineData("/css/EchoGame.css")]
    [InlineData("/echo/art/icon.svg")]
    [InlineData("/dist/blazor-host.js")]
    [InlineData("/dist/app.js")]
    [InlineData("/_content/MudBlazor/MudBlazor.min.css")]
    [InlineData("/_content/MudBlazor/MudBlazor.min.js")]
    public async Task StaticAssetEndpointsSupportConditionalRequests(string path)
    {
        using var response = await fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var etag = response.Headers.ETag;
        Assert.NotNull(etag);
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.IfNoneMatch.Add(etag);
        using var cached = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotModified, cached.StatusCode);
    }

    [Fact]
    public async Task UnknownBrowserRoutesRenderTheNativeNotFoundPageWith404()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/unknown-browser-page");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains("Page introuvable", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken), StringComparison.Ordinal);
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
    public async Task ServerOnlyErrorPageStillRendersWithoutAnInteractiveCircuit()
    {
        using var response = await fixture.Client.GetAsync(new Uri("/Error", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Contains("An error occurred while processing your request.", html, StringComparison.Ordinal);
        Assert.DoesNotContain("\"type\":\"auto\"", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/journey")]
    [InlineData("/api/game/levels")]
    [InlineData("/css/App.css")]
    public async Task ResponsesCarryTheSecurityHeaders(string path)
    {
        using var response = await fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", response.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("strict-origin-when-cross-origin", response.Headers.GetValues("Referrer-Policy").Single());
        Assert.Contains("microphone=()", response.Headers.GetValues("Permissions-Policy").Single(), StringComparison.Ordinal);
        var policy = OwnPolicy(response);
        Assert.Contains("object-src 'none'", policy, StringComparison.Ordinal);
        Assert.Contains("frame-ancestors 'none'", policy, StringComparison.Ordinal);
        Assert.Contains("connect-src 'self' blob:", policy, StringComparison.Ordinal);
        Assert.DoesNotContain("script-src 'self' 'unsafe-inline'", policy, StringComparison.Ordinal);
        Assert.DoesNotContain("://", policy, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EveryInlineScriptCarriesTheNonceOfTheCurrentResponse()
    {
        using var first = await fixture.Client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        using var second = await fixture.Client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        var nonce = NonceOf(first);
        Assert.NotEqual(nonce, NonceOf(second));

        var html = await first.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        var inlineScripts = InlineScriptPattern().Matches(html);
        Assert.NotEmpty(inlineScripts);
        Assert.All(inlineScripts, script => Assert.Contains($"nonce=\"{nonce}\"", WebUtility.HtmlDecode(script.Value), StringComparison.Ordinal));
    }

    [GeneratedRegex("<script(?![^>]*\\ssrc=)[^>]*>")]
    private static partial Regex InlineScriptPattern();

    // Blazor adds its own frame-ancestors-only policy on interactive pages; ours is the one with a script-src.
    private static string OwnPolicy(HttpResponseMessage response) =>
        response.Headers.GetValues("Content-Security-Policy").Single(policy => policy.Contains("script-src", StringComparison.Ordinal));

    private static string NonceOf(HttpResponseMessage response)
    {
        var policy = OwnPolicy(response);
        var start = policy.IndexOf("'nonce-", StringComparison.Ordinal) + "'nonce-".Length;
        return policy[start..policy.IndexOf('\'', start, StringComparison.Ordinal)];
    }

    [Theory]
    [InlineData("/echo/game.html")]
    public async Task StaticEchoPagesLoadNoExternalResources(string path)
    {
        using var response = await fixture.Client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.DoesNotContain("googleapis", html, StringComparison.Ordinal);
        Assert.DoesNotContain("gstatic", html, StringComparison.Ordinal);
        Assert.DoesNotMatch("(src|href)=\"https?://", html);
    }
}
