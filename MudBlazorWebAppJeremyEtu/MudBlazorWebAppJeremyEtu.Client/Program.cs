using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Services;

var builder = WebAssemblyHostBuilder.CreateDefault(args);

builder.RootComponents.Add<MudBlazorWebAppJeremyEtu.Client.Routes>("#app");

// Utiliser un HttpClient singleton pour am�liorer les performances
builder.Services.AddSingleton(sp => new HttpClient { BaseAddress = new Uri(builder.HostEnvironment.BaseAddress) });

// Ajouter les services MudBlazor
builder.Services.AddMudServices();
builder.Services.AddSingleton<IBlazorReadyService, BlazorReadyService>();

await builder.Build().RunAsync();
