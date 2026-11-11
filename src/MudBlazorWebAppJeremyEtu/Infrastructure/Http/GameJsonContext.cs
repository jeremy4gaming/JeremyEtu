using System.Text.Json;
using System.Text.Json.Serialization;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Journey;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Http;

[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, UseStringEnumConverter = true)]
[JsonSerializable(typeof(ApiMessage))]
[JsonSerializable(typeof(AuthRequestDto))]
[JsonSerializable(typeof(AuthResponseDto))]
[JsonSerializable(typeof(ProfileDto))]
[JsonSerializable(typeof(List<ProfileDto>))]
[JsonSerializable(typeof(UpsertProfileRequestDto))]
[JsonSerializable(typeof(ScoreDto))]
[JsonSerializable(typeof(List<ScoreDto>))]
[JsonSerializable(typeof(SubmitScoreRequestDto))]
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
