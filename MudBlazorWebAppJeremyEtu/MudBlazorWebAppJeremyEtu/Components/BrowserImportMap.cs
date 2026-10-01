using System.Runtime.CompilerServices;
using System.Text.Json;
using Microsoft.AspNetCore.Components;

namespace MudBlazorWebAppJeremyEtu.Components;

public static class BrowserImportMap
{
    private static readonly ImportMapDefinition Dependencies = LoadDependencies();
    private static readonly ConditionalWeakTable<ResourceAssetCollection, ImportMapDefinition> Maps = new();

    // The endpoint's asset collection is shared between requests. Cache the
    // combined definition rather than rebuilding the import map for every user.
    public static ImportMapDefinition For(ResourceAssetCollection assets) => Maps.GetValue(assets,
        static collection => ImportMapDefinition.Combine(
            ImportMapDefinition.FromResourceCollection(collection), Dependencies));

    private static ImportMapDefinition LoadDependencies()
    {
        using var stream = typeof(BrowserImportMap).Assembly.GetManifestResourceStream("BrowserImportMap.json")
            ?? throw new InvalidOperationException("The generated browser import map is missing.");
        using var document = JsonDocument.Parse(stream);
        var imports = document.RootElement.GetProperty("imports").EnumerateObject()
            .ToDictionary(entry => entry.Name, entry => entry.Value.GetString()!, StringComparer.Ordinal);
        return new ImportMapDefinition(imports, null, null);
    }
}
