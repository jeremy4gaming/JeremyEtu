#!/usr/bin/env dotnet
// Puts the site online, on an App Service for Windows. `az login` gives the access:
//   dotnet run tools/deploy.cs -- <name of the app> <new folder for a copy of the database>
// It publishes the current commit, says what will change, and waits for a yes. Windows keeps the files of a running site
// open: app_offline.htm stops the site during the copy, and goes at the end whatever happens. The data of the players are
// copied first, and never changed.
#:property RestorePackagesWithLockFile=false
#:property RestoreLockedMode=false

using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

const string Package = "artifacts/azure-publish";
const string Site = "vfs/site/wwwroot/";
const string Offline = Site + "app_offline.htm";
const string Notice = """<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Jeremy Lab</title><p>Le site revient dans une minute.</p></html>""";

if (args is not [var app, var copy] || Directory.Exists(copy))
{
    return Refuse("dotnet run tools/deploy.cs -- <name of the app> <new folder for a copy of the database>");
}

// The browsers keep their copies of the site under the name of its commit.
if (await Read("git", "status", "--porcelain") is not "")
{
    return Refuse("Commit first: the site online must be a commit of the repository.");
}

var commit = await Read("git", "rev-parse", "HEAD");

// Azure can ask for TLS 1.3, which .NET only speaks on a Mac when it is told to.
AppContext.SetSwitch("System.Net.Security.UseNetworkFramework", isEnabled: true);
using var azure = new HttpClient { BaseAddress = new Uri($"https://{app}.scm.azurewebsites.net/api/"), Timeout = TimeSpan.FromMinutes(4) };
azure.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await Read("az", "account", "get-access-token",
    "--resource", "https://management.azure.com/", "--query", "accessToken", "--output", "tsv"));

if (Directory.Exists(Package))
{
    Directory.Delete(Package, recursive: true);
}

var published = await Process.RunAsync("dotnet",
    ["publish", "src/JeremyEtu/JeremyEtu.csproj", "-c", "Release", "-p:PublishProfile=AzureWindows", "-o", Package]);
if (published.ExitCode != 0)
{
    return published.ExitCode;
}

// Without the version of .NET that the site asks for, Azure would only answer 500.31.
var runtimes = await Lines("dotnet --list-runtimes");
var settings = JsonNode.Parse(await File.ReadAllTextAsync($"{Package}/JeremyEtu.runtimeconfig.json"));
foreach (var framework in settings!["runtimeOptions"]!["frameworks"]!.AsArray())
{
    var (name, version) = ((string)framework!["name"]!, (string)framework["version"]!);
    if (!runtimes.Any(line => line.Split(' ') is [var installed, var found, ..] && installed == name && Runs(found, version)))
    {
        return Refuse($"Azure does not have {name} {version} yet.");
    }
}

string[] sent = [.. Directory.EnumerateFiles(Package, "*", SearchOption.AllDirectories)
    .Select(file => Path.GetRelativePath(Package, file).Replace('\\', '/'))];
string[] online = [.. (await Lines("dir /s /b /a-d"))
    .Select(file => file.Replace('\\', '/').Split("/site/wwwroot/", 2) is [_, var path] ? path : throw new FormatException(file))];
// For Windows, a name written in another case is still the same file.
string[] added = [.. sent.Except(online, StringComparer.OrdinalIgnoreCase)];
string[] old = [.. online.Except(sent, StringComparer.OrdinalIgnoreCase)];

Console.WriteLine(await Read("git", "log", "-1", "--format=%h %s"));
Console.WriteLine($"{sent.Length} files, with {added.Length} new ones; {old.Length} old ones to remove from {app}.");
Console.Write("Stop the site for a minute and put this version online? [y/N] ");
if (Console.ReadLine() is not "y")
{
    return 0;
}

using var package = new MemoryStream();
await ZipFile.CreateFromDirectoryAsync(Package, package);
Directory.CreateDirectory(copy);

// From here, Ctrl+C would leave the site closed.
Console.CancelKeyPress += (_, press) => press.Cancel = true;
var closed = Stopwatch.StartNew();
try
{
    await Send(HttpMethod.Put, Offline, () => new StringContent(Notice, Encoding.UTF8, "text/html"));
    // The site ends the requests under way, then lets go of its files.
    await Task.Delay(TimeSpan.FromSeconds(10));
    await CopyDatabase();
    // The site starts again when app_offline.htm goes. Azure would restart it once more a moment later, under the first visitors.
    _ = await Send(HttpMethod.Post, "publish?type=zip&clean=false&restart=false", () => new ByteArrayContent(package.ToArray()))
        ?? throw new InvalidOperationException($"{app} does not take packages.");
    await Parallel.ForEachAsync(old, async (file, _) => await Send(HttpMethod.Delete, Site + file));
}
finally
{
    await Send(HttpMethod.Delete, Offline);
}

using var visitor = new HttpClient();
while (closed.Elapsed < TimeSpan.FromMinutes(5))
{
    try
    {
        if (await visitor.GetStringAsync(new Uri($"https://{app}.azurewebsites.net/health")) is "Healthy")
        {
            Console.WriteLine($"Online, after {closed.Elapsed.TotalSeconds:F0} s without the site. The database is in {copy}.");
            // The branch main is what is online. Going back to an older version leaves it alone: git refuses that push.
            var pushed = await Process.RunAsync("git", ["push", "origin", $"{commit}:refs/heads/main"]);
            Console.WriteLine(pushed.ExitCode == 0 ? "main is at this version." : "main has not moved.");
            return 0;
        }
    }
    catch (HttpRequestException)
    {
        // It is still starting.
    }

    await Task.Delay(TimeSpan.FromSeconds(2));
}

return Refuse("The site does not answer: docs/deploiement.md has the usual causes.");

// The last two files hold what the site had not yet written into the first one.
async Task CopyDatabase()
{
    foreach (var name in (string[])["game.db", "game.db-wal", "game.db-shm"])
    {
        if (await Send(HttpMethod.Get, $"vfs/data/{name}") is { } file)
        {
            await File.WriteAllBytesAsync(Path.Combine(copy, name), file);
        }
        else if (name is "game.db")
        {
            throw new FileNotFoundException("There is no database to copy: nothing was sent.");
        }
    }
}

// What a command of Windows writes, run in the folder of the site.
async Task<string[]> Lines(string command)
{
    var question = new JsonObject { ["command"] = command, ["dir"] = @"site\wwwroot" };
    var answer = JsonNode.Parse(await Send(HttpMethod.Post, "command", () => new StringContent(question.ToJsonString(), Encoding.UTF8, "application/json")));
    return (int)answer!["ExitCode"]! == 0
        ? ((string)answer["Output"]!).Split('\n', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
        : throw new InvalidOperationException($"{command}: {answer["Error"]}");
}

// Null when there is no such file. Azure may close the door for a moment while it unpacks the site: it is asked again.
async Task<byte[]?> Send(HttpMethod method, string path, Func<HttpContent>? content = null)
{
    for (var attempt = 1; ; attempt++)
    {
        using var request = new HttpRequestMessage(method, path) { Content = content?.Invoke() };
        // Without it, a file is neither replaced nor deleted.
        request.Headers.IfMatch.Add(EntityTagHeaderValue.Any);
        try
        {
            using var response = await azure.SendAsync(request);
            return response.StatusCode == HttpStatusCode.NotFound
                ? null
                : await response.EnsureSuccessStatusCode().Content.ReadAsByteArrayAsync();
        }
        catch (HttpRequestException error) when (attempt < 6 && error.StatusCode is null or >= HttpStatusCode.InternalServerError)
        {
            await Task.Delay(TimeSpan.FromSeconds(3));
        }
    }
}

// A later correction of the same version runs the site too.
static bool Runs(string found, string asked) =>
    found == asked || (Version.TryParse(found, out var have) && Version.TryParse(asked, out var need)
        && (have.Major, have.Minor) == (need.Major, need.Minor) && have > need);

static async Task<string> Read(string program, params string[] arguments)
{
    var result = await Process.RunAndCaptureTextAsync(program, arguments);
    return result.ExitStatus.ExitCode == 0
        ? result.StandardOutput.Trim()
        : throw new InvalidOperationException($"{program}: {result.StandardError}");
}

static int Refuse(string reason)
{
    Console.Error.WriteLine(reason);
    return 1;
}
