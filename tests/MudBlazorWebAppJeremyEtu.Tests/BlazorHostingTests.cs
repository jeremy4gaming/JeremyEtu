using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class BlazorHostingTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    [Theory]
    [InlineData("/")]
    [InlineData("/a-propos")]
    [InlineData("/draw")]
    [InlineData("/immersive")]
    [InlineData("/journey")]
    [InlineData("/echo")]
    [InlineData("/echo/maquettes")]
    public async Task PagesPrerenderWithAFingerprintingImportMapAndNoExternalDependencies(string path)
    {
        using var response = await fixture.Client.GetAsync(path, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        var start = html.IndexOf("<script type=\"importmap\"", StringComparison.Ordinal);
        Assert.True(start >= 0, "Blazor's native import map is missing.");
        var contentStart = html.IndexOf('>', start) + 1;
        var contentEnd = html.IndexOf("</script>", contentStart, StringComparison.Ordinal);
        using var document = JsonDocument.Parse(html[contentStart..contentEnd]);
        var imports = document.RootElement.GetProperty("imports").EnumerateObject().ToDictionary(entry => entry.Name, entry => entry.Value.GetString()!);
        Assert.All(imports.Values, url => Assert.DoesNotContain("://", url));
        Assert.Contains(imports, entry => entry.Key.EndsWith("dist/journey.js", StringComparison.Ordinal));
        Assert.DoesNotContain(imports.Keys, key => key is "three" or "@microsoft/signalr");
    }

    [Theory]
    [InlineData("/Scripts/journey/Assets.js")]
    [InlineData("/js/journey/Assets.js")]
    [InlineData("/Pages/Journey/Journey.razor.js")]
    public async Task JavaScriptSourcesAreNotPublished(string path)
    {
        using var response = await fixture.Client.GetAsync(path, TestContext.Current.CancellationToken);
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
    [InlineData("/echo/index.html")]
    [InlineData("/echo/game.html")]
    [InlineData("/css/EchoGame.css")]
    [InlineData("/echo/art/archipel.svg")]
    [InlineData("/js/blazor-host.js")]
    [InlineData("/_content/MudBlazor/MudBlazor.min.css")]
    [InlineData("/_content/MudBlazor/MudBlazor.min.js")]
    public async Task StaticAssetEndpointsSupportConditionalRequests(string path)
    {
        using var response = await fixture.Client.GetAsync(path, TestContext.Current.CancellationToken);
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
        Assert.Contains("Page introuvable", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task UnknownApiRoutesAreNotRewrittenToHtml()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/unknown-api");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var response = await fixture.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.DoesNotContain("Page introuvable", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task ServerOnlyErrorPageStillRendersWithoutAnInteractiveCircuit()
    {
        using var response = await fixture.Client.GetAsync("/Error", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Contains("An error occurred while processing your request.", html);
        Assert.DoesNotContain("\"type\":\"auto\"", html);
    }
}
