using System.Text.Json;
using System.Text.Json.Serialization;
using JeremyEtu.Features.Immersive;
using JeremyEtu.Features.Journey;
using JeremyEtu.Features.Presence;

namespace JeremyEtu.Infrastructure.Http;

[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, UseStringEnumConverter = true)]
[JsonSerializable(typeof(ScoreDto))]
[JsonSerializable(typeof(List<ScoreDto>))]
[JsonSerializable(typeof(SubmitScoreRequestDto))]
[JsonSerializable(typeof(ReplayRequestDto))]
[JsonSerializable(typeof(ReplayDto))]
[JsonSerializable(typeof(LevelDto))]
[JsonSerializable(typeof(LevelSummaryDto))]
[JsonSerializable(typeof(IReadOnlyList<LevelSummaryDto>))]
[JsonSerializable(typeof(JourneyLevel))]
[JsonSerializable(typeof(JourneyLevelSummary))]
[JsonSerializable(typeof(List<JourneyLevelSummary>))]
[JsonSerializable(typeof(PlayerPresenceDto))]
[JsonSerializable(typeof(PlayerPresenceDto[]))]
[JsonSerializable(typeof(LevelPresenceDto[]))]
internal sealed partial class GameJsonContext : JsonSerializerContext;
