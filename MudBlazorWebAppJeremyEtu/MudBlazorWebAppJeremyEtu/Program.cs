using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.ResponseCompression;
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
builder.Services.Configure<GameTokenOptions>(builder.Configuration.GetSection("GameToken"));
builder.Services.Configure<JsonOptions>(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    options.SerializerOptions.WriteIndented = true;
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

var tokenOptions = builder.Configuration.GetSection("GameToken").Get<GameTokenOptions>() ?? new GameTokenOptions();
var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(tokenOptions.SigningKey));

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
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
}

if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseResponseCompression();
app.UseBlazorFrameworkFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        context.Context.Response.Headers.CacheControl = "public,max-age=31536000,immutable";
    }
});
app.UseRouting();
app.UseAntiforgery();
app.UseCookiePolicy();
app.UseAuthentication();
app.UseAuthorization();

app.MapStaticAssets();

app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode()
    .AddInteractiveWebAssemblyRenderMode()
    .AddAdditionalAssemblies(typeof(MudBlazorWebAppJeremyEtu.Client._Imports).Assembly);

app.MapGameApi();
app.MapHub<ImmersiveGameHub>("/hubs/immersive");

app.Run();
