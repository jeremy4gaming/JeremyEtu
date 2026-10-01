using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Services;
using MudBlazorWebAppJeremyEtu.Components;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Endpoints;
using MudBlazorWebAppJeremyEtu.Hubs;
using MudBlazorWebAppJeremyEtu.Models;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMudServices();
builder.Services.AddSingleton<IBlazorReadyService, BlazorReadyService>();
builder.Services.AddHttpContextAccessor();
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
builder.Services.AddSingleton<JsonFileStore>();
builder.Services.AddSingleton<LevelRepository>();
builder.Services.AddSingleton<ProfileRepository>();
builder.Services.AddSingleton<ScoreRepository>();
builder.Services.AddSingleton<AuthRepository>();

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
app.UseBlazorFrameworkFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        // Module imports, GLSL sources and CSS use stable URLs between deployments.
        // They must be revalidated or clients can keep incompatible versions for a year.
        context.Context.Response.Headers.CacheControl = "no-cache";
    }
});
app.UseRouting();
app.UseCookiePolicy();
app.UseAuthentication();
app.UseAuthorization();
app.UseAntiforgery();

app.MapStaticAssets();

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
