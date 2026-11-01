using Bunit;
using Bunit.TestDoubles;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.JSInterop;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Pages;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class ModuleHostPageTests : BunitContext
{
    public ModuleHostPageTests()
    {
        Services.AddMudServices();
    }

    [Fact]
    public void DrawStartsDisabledThenEnablesTheToolbarOnceTheModuleIsReady()
    {
        var module = JSInterop.SetupModule("./dist/draw.js");
        module.SetupVoid("initDrawing", _ => true).SetVoidResult();

        var cut = Render<Draw>();

        cut.WaitForAssertion(() => Assert.Contains("ready", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal));
        Assert.Empty(cut.FindAll(".draw-loading-panel"));
        Assert.All(cut.FindAll(".draw-toolbar button"), button => Assert.False(button.HasAttribute("disabled")));
        Assert.Equal("Zone de dessin technique", cut.Find("canvas").GetAttribute("aria-label"));
    }

    [Fact]
    public void DrawToolbarButtonsCallTheMatchingModuleFunctions()
    {
        var module = JSInterop.SetupModule("./dist/draw.js");
        module.SetupVoid("initDrawing", _ => true).SetVoidResult();
        foreach (var function in new[] { "clearDrawing", "undoLastPoint", "zoomIn", "zoomOut", "resetZoom" })
        {
            module.SetupVoid(function).SetVoidResult();
        }
        var cut = Render<Draw>();
        cut.WaitForAssertion(() => Assert.Contains("ready", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal));

        for (var index = 0; index < 5; index++)
        {
            cut.FindAll(".draw-toolbar button")[index].Click();
        }

        Assert.Equal(["clearDrawing", "undoLastPoint", "zoomIn", "zoomOut", "resetZoom"],
            module.Invocations.Select(call => call.Identifier).Where(name => name != "initDrawing"));
    }

    [Fact]
    public void DrawToolbarSurvivesAModuleThatFailsAfterStartup()
    {
        var module = JSInterop.SetupModule("./dist/draw.js");
        module.SetupVoid("initDrawing", _ => true).SetVoidResult();
        module.SetupVoid("zoomIn").SetException(new JSException("lost"));
        var cut = Render<Draw>();
        cut.WaitForAssertion(() => Assert.Contains("ready", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal));

        cut.FindAll(".draw-toolbar button")[2].Click();

        Assert.Contains("ready", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal);
    }

    [Fact]
    public void DrawShowsARetryableErrorWhenTheEngineFailsToStart()
    {
        var module = JSInterop.SetupModule("./dist/draw.js");
        module.SetupVoid("initDrawing", _ => true).SetException(new JSException("no webgl"));

        var cut = Render<Draw>();

        cut.WaitForAssertion(() => Assert.Contains("Le moteur de dessin n'a pas démarré", cut.Find(".draw-loading-panel").TextContent, StringComparison.Ordinal));
        Assert.Contains("loading", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal);
        Assert.All(cut.FindAll(".draw-toolbar button"), button => Assert.True(button.HasAttribute("disabled")));
        Assert.Contains("Réessayer", cut.Find(".draw-loading-panel button").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DrawDisposesTheScriptInstanceOnTeardown()
    {
        var module = JSInterop.SetupModule("./dist/draw.js");
        module.SetupVoid("initDrawing", _ => true).SetVoidResult();
        module.SetupVoid("disposeDrawing").SetVoidResult();
        var cut = Render<Draw>();
        cut.WaitForAssertion(() => Assert.Contains("ready", cut.Find(".draw-canvas-shell").ClassName, StringComparison.Ordinal));

        await DisposeComponentsAsync();

        Assert.Contains(module.Invocations, call => call.Identifier == "disposeDrawing");
    }

    [Fact]
    public void EchoLoadingPanelIsShortAndHasNoMockupLinks()
    {
        var cut = Render<Echo>();

        Assert.Equal("Echo", cut.Find("#jn-loading-title").TextContent);
        Assert.DoesNotContain(cut.FindAll(".jn-loading a"), link => link.GetAttribute("href")!.StartsWith("/echo", StringComparison.Ordinal));
        Assert.DoesNotContain("maquette", cut.Markup, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void EchoMountsTheGalleryAndHidesTheLoadingPanel()
    {
        var module = JSInterop.SetupModule("./dist/echo.js");
        var instance = module.SetupModule("mount", _ => true);
        instance.SetupVoid("dispose").SetVoidResult();

        var cut = Render<Echo>();

        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll(".jn-loading")));
        Assert.Single(cut.FindAll(".jn-host > div"));
    }

    [Fact]
    public void EchoOffersAnEscapeHatchAndRetryWhenMountingFails()
    {
        var module = JSInterop.SetupModule("./dist/echo.js");
        // "mount" is deliberately not set up: the strict module rejects the call.

        var cut = Render<Echo>();

        cut.WaitForAssertion(() => Assert.Contains("n’a pas pu démarrer", cut.Find("[role=alert]").TextContent, StringComparison.Ordinal));
        Assert.Equal("Réessayer", cut.Find(".jn-loading button").TextContent);
        var hrefs = cut.FindAll(".jn-loading a").Select(a => a.GetAttribute("href")).ToArray();
        Assert.Equal(["/journey"], hrefs);
    }

    [Fact]
    public async Task EchoDisposesTheMountedInstance()
    {
        var module = JSInterop.SetupModule("./dist/echo.js");
        var instance = module.SetupModule("mount", _ => true);
        instance.SetupVoid("dispose").SetVoidResult();
        var cut = Render<Echo>();
        cut.WaitForAssertion(() => Assert.Empty(cut.FindAll(".jn-loading")));

        await DisposeComponentsAsync();

        Assert.Contains(instance.Invocations, call => call.Identifier == "dispose");
    }
}
