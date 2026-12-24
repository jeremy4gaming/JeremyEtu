namespace JeremyEtu.Infrastructure.Http;

/// <summary>
/// The worker that opens the site without a network (<c>Scripts/site/worker.ts</c>). It carries the revision of the site, so
/// that the browser takes a new version of the site for a new worker, with copies of its own.
/// </summary>
internal static class ServiceWorker
{
    extension(WebApplication app)
    {
        public void MapServiceWorker()
        {
            var script = app.Environment.WebRootFileProvider.GetFileInfo("dist/worker.js");
            app.MapGet("/sw.js", async (HttpContext context) =>
            {
                using var reader = new StreamReader(script.CreateReadStream());
                var code = await reader.ReadToEndAsync(context.RequestAborted).ConfigureAwait(false);
                context.Response.Headers.CacheControl = "no-cache";
                return TypedResults.Text($"const REVISION='{BuildInfo.Revision}';{code}", "text/javascript");
            }).ExcludeFromDescription();
        }
    }
}
