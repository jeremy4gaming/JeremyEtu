using System.Reflection;

namespace JeremyEtu.Infrastructure;

internal static class BuildInfo
{
    private const int ShortLength = 7;

    /// <summary>Commit this build comes from, shortened. The SDK adds it to the version of the assembly.</summary>
    public static string? Revision { get; } =
        typeof(BuildInfo).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+') is [_, { Length: >= ShortLength } commit]
            ? commit[..ShortLength]
            : null;
}
