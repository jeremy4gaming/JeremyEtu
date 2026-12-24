using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using JeremyEtu.Features.Presence;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace JeremyEtu.Tests;

/// <summary>Two browsers on the real hub, through the messages of <c>presence-hub.ts</c>.</summary>
public sealed class GameHubTests(GameApiFixture fixture) : IClassFixture<GameApiFixture>
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    [Fact]
    public async Task PlayersOfALevelSeeEachOtherArriveMoveAndLeave()
    {
        await using var ada = await PlayerAsync("Ada", "hub-a");
        await using var zoe = await PlayerAsync("Zoé", "hub-a");

        Assert.Equal("Ada", Assert.Single(await zoe.NextAsync<PlayerPresenceDto[]>("ReceivePlayers")).PlayerName);
        Assert.Equal("Zoé", (await ada.NextAsync<PlayerPresenceDto>("ReceivePlayerJoined")).PlayerName);

        // Everything a client sends is untrusted, starting with its identity.
        await zoe.SendAsync("UpdatePlayer", State("hub-a") with { ConnectionId = "ada", Progress = 900, Attempts = -4, Color = "url(//x)" });
        var moved = await ada.NextAsync<PlayerPresenceDto>("ReceivePlayerUpdated");
        Assert.Equal((zoe.Id, 100, 0, "#22d3ee"), (moved.ConnectionId, moved.Progress, moved.Attempts, moved.Color));

        await zoe.DisposeAsync();
        Assert.Equal(zoe.Id, await ada.NextAsync<string>("ReceivePlayerLeft"));
    }

    [Fact]
    public async Task AnUpdateFromAnotherLevelMovesThePlayerThere()
    {
        await using var ada = await PlayerAsync("Ada", "hub-b");
        await using var zoe = await PlayerAsync("Zoé", "hub-b");
        await using var bob = await PlayerAsync("Bob", "hub-c");

        await zoe.SendAsync("UpdatePlayer", State("hub-c"));

        Assert.Equal(zoe.Id, await ada.NextAsync<string>("ReceivePlayerLeft"));
        Assert.Equal(zoe.Id, (await bob.NextAsync<PlayerPresenceDto>("ReceivePlayerJoined")).ConnectionId);
    }

    [Fact]
    public async Task ThePlayerCountFollowsTheRunnersStillInTheRace()
    {
        await using var ada = await PlayerAsync("Ada", "hub-d");
        await ada.NextAsync<LevelPresenceDto[]>("ReceiveLevelPresence", levels => levels.Contains(new("hub-d", 1)));

        await ada.SendAsync("UpdatePlayer", State("hub-d") with { IsLevelComplete = true });
        await ada.NextAsync<LevelPresenceDto[]>("ReceiveLevelPresence", levels => levels.All(level => level.LevelId != "hub-d"));
    }

    [Fact]
    public async Task AnInfinitePositionDoesNotCloseTheLevelToTheNextPlayers()
    {
        await using var ada = await PlayerAsync("Ada", "hub-e");

        // A double reads this number as infinity, that JSON cannot write back to anyone.
        var state = JsonSerializer.SerializeToNode(State("hub-e"), JsonSerializerOptions.Web)!;
        state["x"] = JsonNode.Parse("1e999");
        state["rotation"] = JsonNode.Parse("-1e999");
        await ada.SendAsync("UpdatePlayer", state);

        await using var zoe = await PlayerAsync("Zoé", "hub-e");
        var seen = Assert.Single(await zoe.NextAsync<PlayerPresenceDto[]>("ReceivePlayers"));
        Assert.Equal((0, 2, 0), (seen.X, seen.Y, seen.Rotation));
    }

    private static PlayerPresenceDto State(string levelId) =>
        new("", "Zoé", levelId, 1, 2, 0, true, false, false, 10, 1, "#ffffff");

    private async Task<HubPlayer> PlayerAsync(string name, string levelId)
    {
        var player = new HubPlayer(new HubConnectionBuilder()
            .WithUrl(new Uri(fixture.Factory.Server.BaseAddress, "hubs/presence"), options =>
            {
                options.Transports = HttpTransportType.LongPolling;
                options.HttpMessageHandlerFactory = _ => fixture.Factory.Server.CreateHandler();
            })
            .Build());
        await player.JoinAsync(name, levelId).ConfigureAwait(false);
        return player;
    }

    private sealed class HubPlayer : IAsyncDisposable
    {
        private readonly HubConnection _connection;
        private readonly ConcurrentDictionary<string, BlockingCollection<object>> _received = new(StringComparer.Ordinal);

        public HubPlayer(HubConnection connection)
        {
            _connection = connection;
            Listen<PlayerPresenceDto[]>("ReceivePlayers");
            Listen<PlayerPresenceDto>("ReceivePlayerJoined");
            Listen<PlayerPresenceDto>("ReceivePlayerUpdated");
            Listen<string>("ReceivePlayerLeft");
            Listen<LevelPresenceDto[]>("ReceiveLevelPresence");
        }

        public string Id { get; private set; } = "";

        public async Task JoinAsync(string name, string levelId)
        {
            await _connection.StartAsync(Token).ConfigureAwait(false);
            Id = _connection.ConnectionId!;
            await SendAsync("JoinLevel", levelId, name, "#22d3ee").ConfigureAwait(false);
        }

        public Task SendAsync(string method, params object?[] args) => _connection.InvokeCoreAsync(method, args, Token);

        /// <summary>The next message of this kind, or the first one that matches.</summary>
        public Task<T> NextAsync<T>(string message, Func<T, bool>? match = null) => Task.Run(() =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Token);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            return _received[message].GetConsumingEnumerable(timeout.Token).Cast<T>().First(value => match?.Invoke(value) ?? true);
        }, Token);

        public ValueTask DisposeAsync() => _connection.DisposeAsync();

        private void Listen<T>(string message) where T : notnull
        {
            var queue = _received[message] = [];
            _connection.On<T>(message, value => queue.Add(value));
        }
    }
}
