using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Application;
using MudBlazorWebAppJeremyEtu.Components;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Endpoints;
using MudBlazorWebAppJeremyEtu.Hubs;
using MudBlazorWebAppJeremyEtu.Models;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMudServices();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<MudBlazorWebAppJeremyEtu.Client.Services.IInitialTheme, MudBlazorWebAppJeremyEtu.Services.CookieInitialTheme>();
builder.Services.AddMemoryCache();
builder.Services.AddSignalR();
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat([
        "application/octet-stream",
        "application/wasm",
        "application/javascript",
        "text/css"
    ]);
});

builder.Services.Configure<CookiePolicyOptions>(options =>
{
    options.Secure = CookieSecurePolicy.Always;
});

builder.Services.Configure<GameStorageOptions>(builder.Configuration.GetSection("GameStorage"));
builder.Services.AddOptions<GameTokenOptions>()
    .BindConfiguration("GameToken")
    .Validate(options => options.HasValidSigningKey(builder.Environment.IsDevelopment()),
        "Configure GameToken__SigningKey with a secret of at least 32 UTF-8 bytes; development keys are forbidden in production.")
    .Validate(options => options.TokenMinutes > 0, "GameToken:TokenMinutes must be positive.")
    .ValidateOnStart();
builder.Services.Configure<JsonOptions>(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    options.SerializerOptions.WriteIndented = true;
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer();
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<IOptions<GameTokenOptions>>((options, configuredTokenOptions) =>
    {
        var tokenOptions = configuredTokenOptions.Value;
        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(tokenOptions.SigningKey));
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
            ValidIssuer = tokenOptions.Issuer,
            ValidAudience = tokenOptions.Audience,
            IssuerSigningKey = signingKey,
            ClockSkew = TimeSpan.FromSeconds(30)
        };
    });

builder.Services.AddAuthorization();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddGameStorage();
builder.Services.AddGameApplication();

builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddInteractiveWebAssemblyComponents();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseWebAssemblyDebugging();
}
else
{
    app.UseExceptionHandler("/Error", createScopeForErrors: true);
    app.UseHsts();
    app.UseHttpsRedirection();
}

app.UseResponseCompression();
app.UseWhen(context => !context.Request.Path.StartsWithSegments("/api") &&
    !context.Request.Path.StartsWithSegments("/hubs") &&
    context.Request.GetTypedHeaders().Accept?.Any(media => media.MediaType == "text/html" && media.Quality != 0) == true,
    branch => branch.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true));
app.UseRouting();
app.UseCookiePolicy();
app.UseAuthentication();
app.UseAuthorization();
app.UseAntiforgery();

// .NET 10 serves fingerprinted assets with precompressed Brotli/Gzip variants.
// Stable module URLs are revalidated with ETags instead of bypassing these endpoints.
app.MapStaticAssets().ShortCircuit();

app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode()
    .AddInteractiveWebAssemblyRenderMode()
    .AddAdditionalAssemblies(typeof(MudBlazorWebAppJeremyEtu.Client._Imports).Assembly);

app.MapGameApi();
app.MapJourneyApi();
app.MapHub<ImmersiveGameHub>("/hubs/immersive");

app.Run();

// Entry point for the server integration tests.
public partial class Program { }
