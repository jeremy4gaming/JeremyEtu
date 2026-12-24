using System.Text.Json;
using System.Text.Json.Nodes;
using JeremyEtu.Client.Islands.Journey.Models;

namespace JeremyEtu.Tests;

/// <summary>
/// One example of each message of the Horizons engine, written by the engine itself (<c>page-messages.test.ts</c>). The tests of
/// the page start from them, so they never invent an answer that the engine cannot give.
/// </summary>
internal static class JourneyMessages
{
    private static readonly string Folder = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../shared/journey"));

    /// <summary>Nothing more, nothing less and no null where the types do not expect it.</summary>
    private static readonly JsonSerializerOptions Exactly = new(JsonSerializerOptions.Strict)
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        IgnoreReadOnlyProperties = true
    };

    public static IEnumerable<string> Names => Directory.EnumerateFiles(Folder, "*.json").Select(file => Path.GetFileNameWithoutExtension(file));

    public static JourneyStart FirstVisit => Read<JourneyStart>("first-visit");

    /// <summary>Level 4, chapter II under way, a record in the first landscape.</summary>
    public static JourneyStart LaterVisit => Read<JourneyStart>("later-visit");

    /// <summary>Where the player stands once the Voyage is over, with every memory.</summary>
    public static JourneyProgress VoyageOver => Run("end-voyage-arrival").End!.Progress;

    public static CollectionView Collection => Read<CollectionView>("collection");

    public static JourneySettings Settings => Read<JourneySettings>("settings");

    public static JourneyRunSummary Run(string name) => Read<JourneyRunSummary>(name);

    public static T Read<T>(string name) => JsonSerializer.Deserialize<T>(Text(name), Exactly)!;

    public static string Write(object? message) => JsonSerializer.Serialize(message, Exactly);

    /// <summary>What the page keeps of a message, and the message.</summary>
    public static (JsonNode? Kept, JsonNode? Sent) ThroughThePage(string name)
    {
        var message = name switch
        {
            "collection" => Write(Read<CollectionView>(name)),
            "settings" => Write(Read<JourneySettings>(name)),
            _ when name.EndsWith("-visit", StringComparison.Ordinal) => Write(Read<JourneyStart>(name)),
            _ => Write(Read<JourneyRunSummary>(name))
        };
        return (JsonNode.Parse(message), JsonNode.Parse(Text(name)));
    }

    private static string Text(string name) => File.ReadAllText(Path.Combine(Folder, $"{name}.json"));
}
