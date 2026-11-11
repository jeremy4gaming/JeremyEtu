using System.Text.Json.Serialization;
using Microsoft.AspNetCore.ResponseCompression;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Http;

internal static class HttpServiceExtensions
{
    public const string LevelsCachePolicy = "levels";

    public static RouteGroupBuilder WithPublicCache(this RouteGroupBuilder group, int seconds)
    {
        var header = $"public, max-age={seconds}";
        return group.AddEndpointFilter(async (context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = header;
            return await next(context).ConfigureAwait(false);
        });
    }

    public static IServiceCollection AddGameHttp(this IServiceCollection services)
    {
        services.AddProblemDetails();
        services.AddExceptionHandler<ApiExceptionHandler>();
        services.AddValidation();
        services.AddOpenApi();
        services.AddHealthChecks().AddDbContextCheck<GameDbContext>();

        services.ConfigureHttpJsonOptions(options =>
        {
            options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
            options.SerializerOptions.TypeInfoResolverChain.Insert(0, GameJsonContext.Default);
        });
        services.AddSignalR().AddJsonProtocol(options => options.PayloadSerializerOptions.TypeInfoResolverChain.Insert(0, GameJsonContext.Default));
        services.AddOutputCache(options => options.AddPolicy(LevelsCachePolicy, policy => policy.Expire(TimeSpan.FromMinutes(10))));
        services.Configure<CookiePolicyOptions>(options => options.Secure = CookieSecurePolicy.Always);
        services.AddResponseCompression(options =>
        {
            options.EnableForHttps = true;
            options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat([
                "application/octet-stream",
                "application/wasm",
                "application/javascript",
                "text/css"
            ]);
        });
        return services;
    }
}
