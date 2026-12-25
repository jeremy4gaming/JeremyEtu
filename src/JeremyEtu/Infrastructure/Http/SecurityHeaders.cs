using System.Security.Cryptography;
using JeremyEtu.Components;

namespace JeremyEtu.Infrastructure.Http;

internal static class SecurityHeaders
{
    private const string NonceKey = "csp-nonce";

    // Files of this site only, no inline script, a single inline style, and no HTML written by a script (Trusted Types).
    private static readonly string ContentPolicy =
        $"default-src 'none'; script-src 'self'; style-src 'self' {PageTransition.Hash}; img-src 'self'; font-src 'self'; media-src 'self'; connect-src 'self'; " +
        "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
        "require-trusted-types-for 'script'; trusted-types service-worker";

    extension(HttpContext context)
    {
        /// <summary>Allows an inline script of this response only.</summary>
        public string GetCspNonce()
        {
            if (context.Items[NonceKey] is string existing) return existing;
            var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
            context.Items[NonceKey] = nonce;
            return nonce;
        }

        private bool IsIsland => context.GetEndpoint()?.Metadata.GetMetadata<IslandAttribute>() is not null;
    }

    extension(IApplicationBuilder app)
    {
        /// <summary>Headers of every response, errors included: they are written at the last moment, once the page is known.</summary>
        public IApplicationBuilder UseSecurityHeaders(bool contentSecurityPolicy) =>
            app.Use((context, next) =>
            {
                context.Response.OnStarting(() =>
                {
                    Write(context, contentSecurityPolicy);
                    return Task.CompletedTask;
                });
                return next(context);
            });
    }

    private static void Write(HttpContext context, bool contentSecurityPolicy)
    {
        var headers = context.Response.Headers;
        headers.XContentTypeOptions = "nosniff";
        headers.XFrameOptions = "DENY";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
        // Nothing here comes from another site: the pages are isolated from all of them, and the games get a finer clock.
        headers["Cross-Origin-Opener-Policy"] = "same-origin";
        headers["Cross-Origin-Embedder-Policy"] = "require-corp";
        // Other sites show the picture of a shared link, and nothing else.
        headers["Cross-Origin-Resource-Policy"] = context.Request.Path.StartsWithSegments("/share", StringComparison.OrdinalIgnoreCase) ? "cross-origin" : "same-origin";

        // Scalar (development only) ships its own inline bootstrap, which both policies would block.
        if (contentSecurityPolicy && !context.Request.Path.StartsWithSegments("/scalar", StringComparison.OrdinalIgnoreCase))
        {
            headers.ContentSecurityPolicy = context.IsIsland ? IslandPolicy(context.GetCspNonce()) : ContentPolicy;
        }

        if (context.Response.ContentType?.StartsWith("text/html", StringComparison.Ordinal) is true)
        {
            // Asked again at each visit, but kept in memory: going back to a page is instant.
            headers.CacheControl = "no-cache";
            if (!context.IsIsland) headers["Speculation-Rules"] = $"\"{SpeculationRules.Path}\"";
        }
    }

    // Blazor needs WebAssembly, an inline import map and style attributes; the games need blobs for their models and sounds.
    private static string IslandPolicy(string nonce) =>
        $"default-src 'self'; script-src 'self' 'nonce-{nonce}' 'wasm-unsafe-eval'; style-src 'self' {PageTransition.Hash}; style-src-attr 'unsafe-inline'; " +
        "img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob: data:; media-src 'self' blob: data:; " +
        "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";
}
