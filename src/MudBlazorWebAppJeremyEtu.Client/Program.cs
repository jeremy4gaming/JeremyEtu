using System.Runtime.InteropServices.JavaScript;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using MudBlazor.Services;
using MudBlazorWebAppJeremyEtu.Client.Interop;

namespace MudBlazorWebAppJeremyEtu.Client;

internal static class Program
{
    public static async Task Main(string[] args)
    {
        var builder = WebAssemblyHostBuilder.CreateDefault(args);

        if (OperatingSystem.IsBrowser())
        {
            var bootstrapUrl = new Uri(new Uri(builder.HostEnvironment.BaseAddress), "dist/blazor-host.js").AbsoluteUri;
            await JSHost.ImportAsync("blazor-host", bootstrapUrl).ConfigureAwait(false);
            if (BrowserHosting.IsStandalone())
            {
                builder.RootComponents.Add<Routes>("#app");
                builder.RootComponents.Add<HeadOutlet>("head::after");
            }
        }

        builder.Services.AddScoped(_ => new HttpClient { BaseAddress = new Uri(builder.HostEnvironment.BaseAddress) });
        builder.Services.AddMudServices();

        await builder.Build().RunAsync().ConfigureAwait(false);
    }
}
