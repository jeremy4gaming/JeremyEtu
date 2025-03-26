using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using MudBlazor.Services;

var builder = WebAssemblyHostBuilder.CreateDefault(args);

// Utiliser un HttpClient singleton pour améliorer les performances
builder.Services.AddSingleton(sp => new HttpClient { BaseAddress = new Uri(builder.HostEnvironment.BaseAddress) });

// Ajouter les services MudBlazor
builder.Services.AddMudServices();

await builder.Build().RunAsync();
