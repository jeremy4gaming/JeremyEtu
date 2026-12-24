using System.Collections.Concurrent;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using System.Text.Unicode;
using Microsoft.AspNetCore.Components;

namespace JeremyEtu.Components;

/// <summary>Source files that the pages quote: the <c>excerpts/</c> resources of the assembly.</summary>
internal static partial class SourceCode
{
    private static readonly ConcurrentDictionary<(string File, string Start), MarkupString> Known = new();
    private static readonly HtmlEncoder Encoder = HtmlEncoder.Create(UnicodeRanges.All);

    /// <summary>From the line that holds <paramref name="start"/> to the end of its block.</summary>
    public static MarkupString Excerpt(string file, string start) =>
        Known.GetOrAdd((file, start), static key => new(Colour(Cut(Read(key.File), key.Start))));

    private static string Read(string file)
    {
        using var stream = typeof(SourceCode).Assembly.GetManifestResourceStream($"excerpts/{file}")
            ?? throw new ArgumentException($"{file} is not declared as an excerpt.", nameof(file));
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    private static string Cut(string source, string start)
    {
        var lines = source.ReplaceLineEndings("\n").Split('\n');
        var first = Array.FindIndex(lines, line => line.Contains(start, StringComparison.Ordinal));
        if (first < 0) throw new ArgumentException($"No line holds « {start} ».", nameof(start));
        var indent = lines[first].Length - lines[first].TrimStart().Length;
        // The first line that closes something at the same place.
        var last = Array.FindIndex(lines, first + 1, line => line.Length > indent && line[indent] is '}' && line.AsSpan(0, indent).IsWhiteSpace());
        return string.Join('\n', lines[first..(last + 1)].Select(line => line.Length > indent ? line[indent..] : ""));
    }

    private static string Colour(string code)
    {
        var html = new StringBuilder();
        var written = 0;
        foreach (Match token in Token().Matches(code))
        {
            var kind = token.Groups["comment"].Success ? "is-comment" : token.Groups["word"].Success ? "is-word" : null;
            if (kind is null) continue;
            html.Append(Encoder.Encode(code[written..token.Index]))
                .Append("<span class=\"").Append(kind).Append("\">").Append(Encoder.Encode(token.Value)).Append("</span>");
            written = token.Index + token.Length;
        }

        return html.Append(Encoder.Encode(code[written..])).ToString();
    }

    /// <summary>Enough for the TypeScript and the C# of this site. Strings are read so that nothing inside them is taken for a word.</summary>
    [GeneratedRegex(
        """
        (?<comment>//.*|/\*[\s\S]*?\*/)
        |(?<text>'[^'\n]*'|"[^"\n]*"|`[^`]*`)
        |\b(?<word>async|await|break|const|continue|else|export|false|for|foreach|function|if|in|is|let|new|null|of|private|public|return|static|string|true|try|using|var|void|while)\b
        """,
        RegexOptions.IgnorePatternWhitespace | RegexOptions.ExplicitCapture, matchTimeoutMilliseconds: 1000)]
    private static partial Regex Token();
}
