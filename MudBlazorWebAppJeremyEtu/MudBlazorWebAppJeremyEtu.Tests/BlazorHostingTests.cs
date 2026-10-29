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
    [InlineData("/journey-next")]
    [InlineData("/journey-next/maquettes")]
    public async Task PagesPrerenderWithTheSharedBrowserImportMap(string path)
    {
        using var response = await fixture.Client.GetAsync(path, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var html = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        var start = html.IndexOf("<script type=\"importmap\"", StringComparison.Ordinal);
        Assert.True(start >= 0, "Blazor's native import map is missing.");
        var contentStart = html.IndexOf('>', start) + 1;
        var contentEnd = html.IndexOf("</script>", contentStart, StringComparison.Ordinal);
        using var document = JsonDocument.Parse(html[contentStart..contentEnd]);
        var imports = document.RootElement.GetProperty("imports");
        Assert.EndsWith("/build/three.module.js", imports.GetProperty("three").GetString());
        Assert.EndsWith("/build/three.webgpu.js", imports.GetProperty("three/webgpu").GetString());
        Assert.EndsWith("/build/three.tsl.js", imports.GetProperty("three/tsl").GetString());
        Assert.EndsWith("/examples/jsm/", imports.GetProperty("three/addons/").GetString());
        Assert.Contains("@microsoft/signalr@", imports.GetProperty("@microsoft/signalr").GetString());
    }

    [Theory]
    [InlineData("/Css/App.css")]
    [InlineData("/Css/Journey.css")]
    [InlineData("/Pages/Draw.razor.js")]
    [InlineData("/Pages/Immersive.razor.js")]
    [InlineData("/Pages/Journey.razor.js")]
    [InlineData("/Pages/JourneyNext.razor.js")]
    [InlineData("/Css/JourneyNext.css")]
    [InlineData("/js/journey-next/Prototype.js")]
    [InlineData("/journey-next/index.html")]
    [InlineData("/journey-next/game.html")]
    [InlineData("/Css/JourneyNextGame.css")]
    [InlineData("/js/journey-next/game/Game.js")]
    [InlineData("/journey-next/art/archipel.svg")]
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
