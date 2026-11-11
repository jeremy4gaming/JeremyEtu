using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Components;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Journey;
using MudBlazorWebAppJeremyEtu.Features.Levels;
using MudBlazorWebAppJeremyEtu.Features.Presence;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Features.Scores;
using MudBlazorWebAppJeremyEtu.Infrastructure.Http;
using MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;
using MudBlazorWebAppJeremyEtu.Infrastructure.Theme;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMudServices();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<MudBlazorWebAppJeremyEtu.Client.Services.IInitialTheme, CookieInitialTheme>();
builder.Services.AddMemoryCache();
builder.Services.AddSignalR(options => options.MaximumReceiveMessageSize = 16 * 1024);
builder.Services.AddSingleton(TimeProvider.System);

builder.Services.AddGameHttp();
builder.Services.AddGameRateLimiting(builder.Configuration);
builder.Services.AddGamePersistence();
builder.Services.AddGameAuthentication(builder.Environment);
builder.Services.AddScoped<LevelCatalog>();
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
app.UseCookiePolicy();
app.UseAuthentication();
app.UseAuthorization();
app.UseOutputCache();
app.UseAntiforgery();

// ASP.NET Core serves fingerprinted assets with precompressed Brotli/Gzip variants.
// Stable module URLs are revalidated with ETags instead of bypassing these endpoints.
app.MapStaticAssets().ShortCircuit();

app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode(options => options.ContentSecurityFrameAncestorsPolicy = "'none'")
    .AddInteractiveWebAssemblyRenderMode()
    .AddAdditionalAssemblies(typeof(MudBlazorWebAppJeremyEtu.Client._Imports).Assembly);

app.MapHealthChecks("/health");
app.MapAuthEndpoints();
app.MapProfileEndpoints();
app.MapScoreEndpoints();
app.MapLevelEndpoints();
app.MapJourneyEndpoints();
app.MapHub<ImmersiveGameHub>("/hubs/immersive");

app.Run();

// Entry point for the server integration tests.
internal partial class Program { }
