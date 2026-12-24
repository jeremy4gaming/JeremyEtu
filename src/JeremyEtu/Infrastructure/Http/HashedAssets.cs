using Microsoft.AspNetCore.StaticAssets;

namespace JeremyEtu.Infrastructure.Http;

internal static class HashedAssets
{
    /// <summary>Where Vite puts the fonts, the models and the sounds, with a hash of their content in their name.</summary>
    private const string Folder = "dist/assets/";

    extension(StaticAssetsEndpointConventionBuilder assets)
    {
        /// <summary>.NET only knows the fingerprints it made: without this, the browser would ask for these files again on every page.</summary>
        public StaticAssetsEndpointConventionBuilder KeepHashedAssets()
        {
            assets.Add(endpoint =>
            {
                if (endpoint is not RouteEndpointBuilder { RoutePattern.RawText: { } path, RequestDelegate: { } serve } ||
                    !path.StartsWith(Folder, StringComparison.Ordinal)) return;

                endpoint.RequestDelegate = context =>
                {
                    context.Response.OnStarting(() =>
                    {
                        context.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
                        return Task.CompletedTask;
                    });
                    return serve(context);
                };
            });
            return assets;
        }
    }
}
