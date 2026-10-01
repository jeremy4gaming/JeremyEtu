using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;

namespace MudBlazorWebAppJeremyEtu.Client.Interop;

[SupportedOSPlatform("browser")]
internal static partial class BrowserHosting
{
    [JSImport("isStandalone", "blazor-host")]
    internal static partial bool IsStandalone();
}
