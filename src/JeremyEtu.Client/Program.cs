using Microsoft.AspNetCore.Components.WebAssembly.Hosting;

// The server places the interactive components in its pages: there is no root component to add here.
await WebAssemblyHostBuilder.CreateDefault(args).Build().RunAsync().ConfigureAwait(false);
