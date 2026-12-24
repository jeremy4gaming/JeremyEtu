using System.Text.Json.Serialization;
using JeremyEtu.Features.Presence;
using JeremyEtu.Infrastructure.Persistence;
using Microsoft.AspNetCore.ResponseCompression;

namespace JeremyEtu.Infrastructure.Http;

internal static class HttpServiceExtensions
{
    public const string LevelsCachePolicy = "levels";

    extension(RouteGroupBuilder group)
    {
        public RouteGroupBuilder WithPublicCache(int seconds)
        {
            var header = $"public, max-age={seconds}";
            return group.AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = header;
                return await next(context).ConfigureAwait(false);
            });
        }
    }

    extension(IServiceCollection services)
    {
        public IServiceCollection AddGameHttp()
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
            services.AddSignalR()
                // Public hub only: a global limit would also shrink the messages of Blazor's own circuits.
                .AddHubOptions<ImmersiveGameHub>(options => options.MaximumReceiveMessageSize = 16 * 1024)
                .AddJsonProtocol(options => options.PayloadSerializerOptions.TypeInfoResolverChain.Insert(0, GameJsonContext.Default));
            // Without locking: the visitors who ask for the same level together would share one answer, and its cancellation
            // as soon as the first of them leaves.
            services.AddOutputCache(options => options.AddPolicy(LevelsCachePolicy, policy => policy.Expire(TimeSpan.FromMinutes(10)).SetLocking(false)));
            services.AddHsts(options => options.MaxAge = TimeSpan.FromDays(365));
            services.AddResponseCompression(options =>
            {
                options.EnableForHttps = true;
                options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Append("application/octet-stream");
            });
            return services;
        }
    }
}
