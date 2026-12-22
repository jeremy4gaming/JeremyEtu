using System.Globalization;
using System.Threading.RateLimiting;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Http;

internal static class GameRateLimits
{
    public const string Auth = "game-auth";
    public const string Write = "game-write";

    extension(IServiceCollection services)
    {
        public IServiceCollection AddGameRateLimiting(IConfiguration configuration) =>
            services.AddRateLimiter(options =>
            {
                options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
                options.OnRejected = (context, _) =>
                {
                    if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    {
                        context.HttpContext.Response.Headers.RetryAfter =
                            Math.Ceiling(retryAfter.TotalSeconds).ToString(CultureInfo.InvariantCulture);
                    }

                    return ValueTask.CompletedTask;
                };
                options.AddPolicy(Auth, context => FixedWindow(context, configuration.GetValue("RateLimits:AuthPerMinute", 10)));
                options.AddPolicy(Write, context => FixedWindow(context, configuration.GetValue("RateLimits:WritePerMinute", 30)));
            });
    }

    private static RateLimitPartition<string> FixedWindow(HttpContext context, int permitLimit) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = permitLimit, Window = TimeSpan.FromMinutes(1) });
}
