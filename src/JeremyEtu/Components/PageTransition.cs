using System.Security.Cryptography;
using System.Text;

namespace JeremyEtu.Components;

internal static class PageTransition
{
    /// <summary>
    /// A dune rises from one page to the next (<c>Styles/shared.css</c>), games included, unless the visitor asks for less motion. Written in the page itself:
    /// Chrome looks for this rule before the style sheets of a first visit are there, and reports an error without it.
    /// </summary>
    public const string Css = "@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}";

    /// <summary>For the Content-Security-Policy, which refuses any other style written in a page.</summary>
    public static string Hash { get; } = $"'sha256-{Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(Css)))}'";
}
