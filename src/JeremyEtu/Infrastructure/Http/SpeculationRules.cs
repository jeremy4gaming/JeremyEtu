namespace JeremyEtu.Infrastructure.Http;

/// <summary>
/// What the browser prepares while the pointer rests on a link. A content page is drawn in full, so that it opens at
/// once; the page of a game is only downloaded, because drawing it would start its engine.
/// </summary>
internal static class SpeculationRules
{
    public const string Path = "/speculation-rules.json";

    private const string Rules = """
        {
          "prerender": [
            {
              "where": { "and": [{ "href_matches": "/*" }, { "not": { "href_matches": ["/journey", "/immersive", "/draw"] } }] },
              "eagerness": "moderate"
            }
          ],
          "prefetch": [{ "where": { "href_matches": ["/journey", "/immersive", "/draw"] }, "eagerness": "moderate" }]
        }
        """;

    extension(IEndpointRouteBuilder app)
    {
        public void MapSpeculationRules() =>
            app.MapGet(Path, (HttpContext context) =>
            {
                context.Response.Headers.CacheControl = "public, max-age=3600";
                return TypedResults.Text(Rules, "application/speculationrules+json");
            }).ExcludeFromDescription();
    }
}
