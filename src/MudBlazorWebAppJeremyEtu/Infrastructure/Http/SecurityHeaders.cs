using System.Security.Cryptography;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Http;

internal static class SecurityHeaders
{
    private const string NonceKey = "csp-nonce";

    extension(HttpContext context)
    {
        /// <summary>Per-request nonce allowed by the Content-Security-Policy; empty when the policy is disabled.</summary>
        public string GetCspNonce() => context.Items[NonceKey] as string ?? string.Empty;
    }

    extension(IApplicationBuilder app)
    {
        public IApplicationBuilder UseSecurityHeaders(bool contentSecurityPolicy) =>
            app.Use((context, next) =>
            {
                var headers = context.Response.Headers;
                headers.XContentTypeOptions = "nosniff";
                headers.XFrameOptions = "DENY";
                headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

                // Scalar (development only) ships its own inline bootstrap, which the strict policy would block.
                if (contentSecurityPolicy && !context.Request.Path.StartsWithSegments("/scalar", StringComparison.OrdinalIgnoreCase))
                {
                    var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
                    context.Items[NonceKey] = nonce;
                    headers.ContentSecurityPolicy = BuildPolicy(nonce);
                }

                return next(context);
            });
    }

    // 'wasm-unsafe-eval' is required by Blazor WebAssembly; inline styles by MudBlazor and the style attributes
    // of the pages. Scripts are limited to same-origin files and nonce-marked inline blocks.
    private static string BuildPolicy(string nonce) =>
        $"default-src 'self'; script-src 'self' 'nonce-{nonce}' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data:; media-src 'self' blob: data:; " +
        "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
}
