using System.Text.Json;

namespace MudBlazorWebAppJeremyEtu.Client.Pages.JourneyScreens.Models;

/// <summary>
/// Tolerant readers for the progression payloads: a missing, partial or unexpected field gives a default
/// value, so an older save or a newer engine never breaks the menus.
/// </summary>
internal static class JsonFields
{
    extension(JsonElement element)
    {
        public bool IsObject => element.ValueKind == JsonValueKind.Object;

        public JsonElement Field(string name) => element.IsObject && element.TryGetProperty(name, out var value) ? value : default;

        public string? Text(string name) => element.Field(name) is { ValueKind: JsonValueKind.String } value ? value.GetString() : null;

        public bool Flag(string name) => element.Field(name).ValueKind == JsonValueKind.True;

        /// <summary>A flag that tells « false » from « not sent ».</summary>
        public bool? OptionalFlag(string name) => element.Field(name).ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => null
        };

        /// <summary>A finite number, never negative.</summary>
        public double Number(string name, double fallback = 0) =>
            element.Field(name) is { ValueKind: JsonValueKind.Number } value && value.TryGetDouble(out var number) && double.IsFinite(number)
                ? Math.Max(0, number)
                : fallback;

        public int Count(string name, int fallback = 0) => (int)Math.Min(Math.Floor(element.Number(name, fallback)), int.MaxValue);

        public long LongCount(string name) => (long)element.Number(name);

        public IEnumerable<JsonElement> Items(string name) =>
            element.Field(name) is { ValueKind: JsonValueKind.Array } value ? value.EnumerateArray() : Enumerable.Empty<JsonElement>();

        /// <summary>Reads a list and leaves out the entries that <paramref name="parse"/> rejects.</summary>
        public IReadOnlyList<T> List<T>(string name, Func<JsonElement, T?> parse)
            where T : class => [.. element.Items(name).Select(parse).OfType<T>()];

        /// <summary>Identifiers sent either as strings or as objects with an <c>id</c>.</summary>
        public IReadOnlyList<string> Ids(string name) =>
            element.List(name, item => item.ValueKind == JsonValueKind.String ? item.GetString() : item.Text("id"));
    }
}
