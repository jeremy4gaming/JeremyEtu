using System.Text.Json;
using Bunit;
using JeremyEtu.Client.Islands.Draw;
using Microsoft.JSInterop;

namespace JeremyEtu.Tests;

public sealed class DrawIslandTests : BunitContext
{
    /// <summary>What <c>draw/workshop.ts</c> sends for an open part of three points.</summary>
    private const string OpenPart = """
        {"sides":[{"index":0,"name":"AB","length":80.5,"editable":true},{"index":1,"name":"BC","length":30,"editable":true}],
         "corners":[{"index":1,"name":"B","degrees":90,"editable":true}],
         "points":3,"closed":false,"length":110.5,"area":0,"removable":"C","canClose":true,"canUndo":true,"canRedo":false,
         "step":10,"keepShape":false}
        """;

    private readonly BunitJSModuleInterop _module;

    public DrawIslandTests()
    {
        _module = JSInterop.SetupModule("./dist/draw.js");
        _module.Mode = JSRuntimeMode.Loose;
    }

    [Fact]
    public async Task DrawShowsTheMeasuresOfThePart()
    {
        var cut = await RenderPartAsync(OpenPart);

        Assert.Contains("110,5 mm", cut.Find(".draw-totals").TextContent, StringComparison.Ordinal);
        Assert.Contains("—", cut.Find(".draw-totals").TextContent, StringComparison.Ordinal);
        Assert.Equal(["80.5", "30", "90"], cut.FindAll(".draw-fields input").Select(input => input.GetAttribute("value")));
        Assert.Equal("10 mm", cut.Find(".draw-steps [aria-pressed=true]").TextContent);
        Assert.Contains("Supprimer C", cut.Find(".draw-toolbar").TextContent, StringComparison.Ordinal);
        Assert.Empty(cut.FindAll(".draw-empty"));
    }

    [Fact]
    public async Task DrawSendsTheActionsAndTheTypedValuesToTheSheet()
    {
        var cut = await RenderPartAsync(OpenPart);

        foreach (var label in new[] { "Annuler", "Fermer", "Supprimer C", "Exemple", "Nouvelle pièce", "SVG", "PNG" })
        {
            await cut.FindAll("button").Single(button => button.TextContent.Trim() == label).ClickAsync();
        }
        await cut.FindAll(".draw-fields input")[0].ChangeAsync("42.25");
        await cut.FindAll(".draw-fields input")[2].ChangeAsync("120");
        await cut.FindAll(".draw-fields input")[0].ChangeAsync("");
        await cut.FindAll(".draw-steps button")[1].ClickAsync();
        await cut.Find(".draw-check input").ChangeAsync(true);

        // bUnit groups the calls by function: their order is not compared.
        string[] expected =
        [
            "undo()", "toggleClosed()", "deletePoint()", "loadExample()", "clearDrawing()", "exportSvg()", "exportPng()",
            "setSideLength(0,42.25)", "setCornerAngle(1,120)", "setOptions(1,false)", "setOptions(10,true)",
            "setSideLength(0,0)" // An emptied field: the sheet refuses it and sends the current length back.
        ];
        var calls = _module.Invocations.Where(call => call.Identifier != "initDrawing")
            .Select(call => $"{call.Identifier}({JsonSerializer.Serialize(call.Arguments).Trim('[', ']')})");
        Assert.Equal(expected.Order(StringComparer.Ordinal), calls.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task DrawDisablesWhatAnEmptySheetCannotDo()
    {
        var cut = await RenderPartAsync("""{"sides":[],"corners":[],"points":0,"canUndo":false}""");

        Assert.NotEmpty(cut.FindAll(".draw-empty"));
        Assert.Equal(["Exemple"], cut.FindAll(".draw-toolbar button:not([disabled])").Select(button => button.TextContent.Trim()));
        Assert.All(cut.FindAll(".draw-export button"), button => Assert.True(button.HasAttribute("disabled")));
    }

    [Fact]
    public async Task DrawReportsAFailedExportAndKeepsWorking()
    {
        _module.SetupVoid("exportPng").SetException(new JSException("canvas"));
        var cut = await RenderPartAsync(OpenPart);

        await cut.FindAll(".draw-export button")[1].ClickAsync();
        Assert.Contains("L’export a échoué", cut.Find("[role=alert]").TextContent, StringComparison.Ordinal);

        await cut.InvokeAsync(() => cut.Instance.OnSketchChanged(OpenPart));
        Assert.Empty(cut.FindAll("[role=alert]"));
    }

    [Fact]
    public void DrawShowsARetryableErrorWhenTheSheetFailsToStart()
    {
        var start = _module.SetupVoid("initDrawing", _ => true);
        start.SetException(new JSException("blocked"));

        var cut = Render<DrawIsland>();

        cut.WaitForAssertion(() => Assert.Contains("L’atelier n’a pas démarré", cut.Find(".draw-loading-panel").TextContent, StringComparison.Ordinal));
        Assert.All(cut.FindAll(".draw-toolbar button"), button => Assert.True(button.HasAttribute("disabled")));
        Assert.Contains("Réessayer", cut.Find(".draw-loading-panel button").TextContent, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DrawDisposesTheScriptInstanceOnTeardown()
    {
        _ = await RenderPartAsync(OpenPart);

        await DisposeComponentsAsync();

        Assert.Contains(_module.Invocations, call => call.Identifier == "disposeDrawing");
    }

    private async Task<IRenderedComponent<DrawIsland>> RenderPartAsync(string state)
    {
        var cut = Render<DrawIsland>();
        cut.WaitForAssertion(() => Assert.Contains("ready", cut.Find(".draw-sheet-shell").ClassName, StringComparison.Ordinal));
        await cut.InvokeAsync(() => cut.Instance.OnSketchChanged(state)).ConfigureAwait(true);
        return cut;
    }
}
