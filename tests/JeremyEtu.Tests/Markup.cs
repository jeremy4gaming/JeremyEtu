using AngleSharp.Dom;

namespace JeremyEtu.Tests;

internal static class Markup
{
    extension(INode node)
    {
        /// <summary>What is written there, with one plain space between two words and between two elements.</summary>
        public string Words => string.Join(' ', node.Descendants<IText>().SelectMany(text => text.Data.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)));
    }
}
