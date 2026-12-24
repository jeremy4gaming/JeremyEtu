using JeremyEtu.Components;
using JeremyEtu.Features.Journey;
using JeremyEtu.Features.Levels;
using JeremyEtu.Features.Presence;
using JeremyEtu.Features.Races;
using JeremyEtu.Features.Scores;
using JeremyEtu.Infrastructure.Http;
using JeremyEtu.Infrastructure.Persistence;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMemoryCache();
builder.Services.AddSingleton(TimeProvider.System);

builder.Services.AddGameHttp();
builder.Services.AddGameRateLimiting(builder.Configuration);
builder.Services.AddGamePersistence();
builder.Services.AddScoped<LevelCatalog>();
builder.Services.AddScoped<CourseStore>();
builder.Services.AddSingleton<PlayerPresenceRegistry>();

builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddInteractiveWebAssemblyComponents();

var app = builder.Build();

app.UseSecurityHeaders(builder.Configuration.GetValue("Security:ContentSecurityPolicy:Enabled", true));

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference(options => options.WithTitle("Jeremy Lab API"));
}
else
{
    app.UseExceptionHandler("/Error", createScopeForErrors: true);
    app.UseHsts();
    app.UseHttpsRedirection();
}

app.UseResponseCompression();
app.UseWhen(context => !context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase) &&
    !context.Request.Path.StartsWithSegments("/hubs", StringComparison.OrdinalIgnoreCase) &&
    context.Request.GetTypedHeaders().Accept?.Any(media => media.MediaType == "text/html" && media.Quality != 0) == true,
    branch => branch.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true));
app.UseRouting();
app.UseRateLimiter();
app.UseOutputCache();

// ASP.NET Core serves fingerprinted assets with precompressed Brotli/Gzip variants.
// Stable module URLs are revalidated with ETags instead of bypassing these endpoints.
app.MapStaticAssets().KeepHashedAssets().ShortCircuit();

app.MapRazorComponents<App>()
    // The policy of SecurityHeaders already forbids framing.
    .AddInteractiveServerRenderMode(options => options.ContentSecurityFrameAncestorsPolicy = null)
    .AddInteractiveWebAssemblyRenderMode()
    // No page has a form. With these tokens, every page would set a cookie and leave the back/forward cache.
    .DisableAntiforgery();

app.MapSpeculationRules();
app.MapServiceWorker();

// Pages that moved into others.
foreach (var (from, to) in new[] { ("/home", "/"), ("/jeux", "/projets"), ("/contact", "/a-propos#contact"), ("/demo", "/sous-le-capot") })
{
    app.MapGet(from, () => TypedResults.LocalRedirect(to, permanent: true)).ExcludeFromDescription();
}

app.MapHealthChecks("/health");
app.MapScoreEndpoints();
app.MapRaceEndpoints();
app.MapLevelEndpoints();
app.MapJourneyEndpoints();
app.MapHub<ImmersiveGameHub>("/hubs/immersive", options => options.AllowStatefulReconnects = true);

app.Run();
