using Microsoft.AspNetCore.Components;

namespace JeremyEtu.Components;

internal static class AssetUrls
{
    extension(ResourceAssetCollection assets)
    {
        /// <summary>Address of a file from the root of the site, with its fingerprint: the browser keeps it for good.</summary>
        public string Url(string path) => "/" + assets[path];

        /// <summary>
        /// Fonts of the style sheets, under the name that the build gave them: announced in the head, they arrive with the
        /// style sheet instead of after it.
        /// </summary>
        public IEnumerable<string> Fonts(params string[] names) =>
            from path in assets.PathsUnder("dist/assets/", ".woff2")
            where names.Contains(path["dist/assets/".Length..path.LastIndexOf('-', StringComparison.Ordinal)], StringComparer.Ordinal)
            select "/" + path;

        /// <summary>
        /// Script of an island, and the code that the build shares between the two games (Three.js above all). Each one comes
        /// with the hash that the import map announces: a browser that loads it without the hash loads it again with it.
        /// </summary>
        public IEnumerable<(string Url, string? Integrity)> Scripts(IslandAttribute island) =>
            (island.GameStyle is null ? [] : assets.PathsUnder("dist/chunks/", ".js"))
            .Prepend(island.Script)
            .Select(path => (assets.Url(path), assets.FirstOrDefault(asset => asset.Url == assets[path])?.ValueOf("integrity")));

        /// <summary>
        /// All that .NET needs to run in the browser. Blazor takes most of it while the island is played, and leaves the engine
        /// for the second visit, the first one without the server. The page takes the rest when it is left
        /// (<c>Scripts/site/offline.ts</c>), with the worker and the levels of its game: the island then opens at once, even
        /// without a network.
        /// </summary>
        /// <param name="island">Page that is left.</param>
        /// <param name="endpoints">Where Blazor adds the list of these files, which is not a file itself.</param>
        public IEnumerable<string> NextVisit(IslandAttribute island, EndpointDataSource endpoints) => assets.PathsUnder("_framework/", ".wasm", ".js")
            .Where(path => !path.StartsWith("_framework/blazor.", StringComparison.Ordinal))
            .Select(assets.Url)
            .Append(
                (from endpoint in endpoints.Endpoints.OfType<RouteEndpoint>()
                 let path = endpoint.RoutePattern.RawText
                 where path.StartsWith("_framework/resource-collection", StringComparison.Ordinal)
                 // The same list also has an address without a fingerprint, which the browser would not keep.
                 where path.Split('.') is [_, _, "js"]
                 select "/" + path).First())
            .Concat(island.Worker is { } worker ? assets.PathsUnder(worker, ".js").Select(path => "/" + path) : [])
            .Concat(island.Levels is { } levels ? [levels] : []);

        /// <summary>
        /// Files of a folder, as the build named them. The collection has a file once for each way to send it, and its compressed
        /// copies beside it, with an extension of their own.
        /// </summary>
        private IEnumerable<string> PathsUnder(string folder, params string[] extensions) => assets
            .Select(asset => asset.ValueOf("label"))
            .OfType<string>()
            .Where(path => path.StartsWith(folder, StringComparison.Ordinal) && extensions.Contains(Path.GetExtension(path), StringComparer.Ordinal))
            .Distinct(StringComparer.Ordinal);
    }

    private static string? ValueOf(this ResourceAsset asset, string name) =>
        asset.Properties?.FirstOrDefault(property => property.Name == name)?.Value;
}
