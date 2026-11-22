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
}
