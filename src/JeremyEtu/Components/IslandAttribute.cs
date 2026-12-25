namespace JeremyEtu.Components;

/// <summary>
/// A page that hosts an interactive component. Only these pages load Blazor in the browser, under the wider
/// Content-Security-Policy that it needs; all the others are plain HTML.
/// </summary>
/// <param name="script">Script that the component imports, announced in the head so that it downloads without waiting for Blazor.</param>
[AttributeUsage(AttributeTargets.Class)]
internal sealed class IslandAttribute(string script) : Attribute
{
    public string Script { get; } = script;

    /// <summary>Style sheet of a full-screen game, which replaces the one of the site.</summary>
    public string? GameStyle { get; init; }

    /// <summary>Fonts of its first screen, announced in the head as well.</summary>
    public string[] Fonts { get; init; } = ["archivo", "archivo-titre"];

    /// <summary>Script that it runs beside the page, up to the hash that the build adds to its name.</summary>
    public string? Worker { get; init; }

    /// <summary>Address of the list of its levels: the browser keeps them all, to play without a network.</summary>
    public string? Levels { get; init; }
}
