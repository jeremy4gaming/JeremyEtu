using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Models;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class JsonFileStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "JeremyEtu.Tests", Guid.NewGuid().ToString("N"));
    private readonly JsonFileStore _store;

    public JsonFileStoreTests()
    {
        _store = new JsonFileStore(new TestEnvironment { ContentRootPath = _root }, Options.Create(new GameStorageOptions()));
    }

    [Theory]
    [InlineData("../outside.json")]
    [InlineData("..\\outside.json")]
    [InlineData("profiles/../../outside.json")]
    [InlineData("profiles\\..\\..\\outside.json")]
    [InlineData("/outside.json")]
    public async Task ReadsAndWritesCannotEscapeTheStorageRoot(string path)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => _store.ReadAsync<object>(path, TestContext.Current.CancellationToken));
        await Assert.ThrowsAsync<ArgumentException>(() => _store.WriteAsync(path, new { value = 1 }, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task CancelledWritesKeepThePreviousDocumentAndLeaveNoTemporaryFiles()
    {
        await _store.WriteAsync("profiles/player.json", new { value = 1 }, TestContext.Current.CancellationToken);
        using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            _store.WriteAsync("profiles/player.json", new { value = 2 }, cancellation.Token));
        var document = await _store.ReadAsync<JsonElement>("profiles/player.json", TestContext.Current.CancellationToken);
        Assert.Equal(1, document.GetProperty("value").GetInt32());
        Assert.Empty(Directory.EnumerateFiles(_root, "*.tmp", SearchOption.AllDirectories));
    }

    [Fact]
    public async Task ConcurrentReadersOnlySeeCompleteDocuments()
    {
        await _store.WriteAsync("profiles/player.json", new { value = 0, text = new string('a', 8192) }, TestContext.Current.CancellationToken);
        var writers = Enumerable.Range(1, 30).Select(value =>
            _store.WriteAsync("profiles/player.json", new { value, text = new string('a', 8192) }, TestContext.Current.CancellationToken));
        var readers = Enumerable.Range(0, 30).Select(async _ =>
        {
            var document = await _store.ReadAsync<JsonElement>("profiles/player.json", TestContext.Current.CancellationToken);
            Assert.InRange(document.GetProperty("value").GetInt32(), 0, 30);
            Assert.Equal(8192, document.GetProperty("text").GetString()!.Length);
        });
        await Task.WhenAll(writers.Concat(readers));
        Assert.Empty(Directory.EnumerateFiles(_root, "*.tmp", SearchOption.AllDirectories));
    }

    public void Dispose() => Directory.Delete(_root, recursive: true);

    private sealed class TestEnvironment : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "MudBlazorWebAppJeremyEtu";
        public string EnvironmentName { get; set; } = "Development";
        public string ContentRootPath { get; set; } = string.Empty;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = string.Empty;
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
    }
}
