using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Auth;
using MudBlazorWebAppJeremyEtu.Features.Profiles;
using MudBlazorWebAppJeremyEtu.Features.Scores;
using MudBlazorWebAppJeremyEtu.Infrastructure.Storage;

namespace MudBlazorWebAppJeremyEtu.Infrastructure.Persistence;

/// <summary>
/// One-time import of the accounts, profiles and scores that older versions kept as JSON files
/// (<c>auth/users.json</c>, <c>profiles/*.json</c>, <c>scores/*.json</c>). It only runs while the database
/// is empty and never modifies or deletes the source files, which remain a backup.
/// </summary>
public sealed partial class LegacyJsonImporter(
    GameDbContext db,
    GameStoragePaths paths,
    ILookupNormalizer normalizer,
    ILogger<LegacyJsonImporter> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task ImportAsync(CancellationToken cancellationToken)
    {
        if (await db.Users.AnyAsync(cancellationToken) || await db.Profiles.AnyAsync(cancellationToken) || await db.Scores.AnyAsync(cancellationToken))
        {
            return;
        }

        var root = new[] { paths.DataDirectory, paths.ContentDirectory }
            .FirstOrDefault(directory => File.Exists(Path.Combine(directory, "auth", "users.json"))
                || Directory.Exists(Path.Combine(directory, "profiles"))
                || Directory.Exists(Path.Combine(directory, "scores")));
        if (root is null)
        {
            return;
        }

        var users = await ReadUsersAsync(Path.Combine(root, "auth", "users.json"), cancellationToken);
        var profiles = await ReadFolderAsync<ProfileDto>(Path.Combine(root, "profiles"), cancellationToken);
        var scores = await ReadFolderAsync<ScoreDto>(Path.Combine(root, "scores"), cancellationToken);

        var importedUsers = new Dictionary<string, AppUser>(StringComparer.OrdinalIgnoreCase);
        foreach (var (userName, passwordHash) in users)
        {
            if (importedUsers.ContainsKey(userName))
            {
                continue;
            }

            var user = new AppUser
            {
                Id = Guid.NewGuid().ToString(),
                UserName = userName,
                NormalizedUserName = normalizer.NormalizeName(userName),
                PasswordHash = passwordHash,
                SecurityStamp = Guid.NewGuid().ToString(),
                ConcurrencyStamp = Guid.NewGuid().ToString(),
                LockoutEnabled = true
            };
            importedUsers[userName] = user;
            db.Users.Add(user);
        }

        foreach (var dto in profiles)
        {
            importedUsers.TryGetValue(dto.DisplayName, out var owner);
            db.Profiles.Add(new Profile
            {
                Id = dto.Id,
                DisplayName = dto.DisplayName,
                Bio = dto.Bio,
                TotalStars = dto.TotalStars,
                RankedScores = dto.RankedScores,
                JoinedAtUtc = dto.JoinedAtUtc,
                UserId = owner is not null && db.Profiles.Local.All(existing => existing.UserId != owner.Id) ? owner.Id : null
            });
        }

        foreach (var dto in scores)
        {
            db.Scores.Add(new Score
            {
                Id = dto.Id,
                PlayerId = dto.PlayerId,
                PlayerName = dto.PlayerName,
                LevelId = dto.LevelId,
                LevelName = dto.LevelName,
                Attempts = dto.Attempts,
                Accuracy = dto.Accuracy,
                Percentage = dto.Percentage,
                Stars = dto.Stars,
                CompletedAtUtc = dto.CompletedAtUtc,
                IsVerified = dto.IsVerified
            });
        }

        await db.SaveChangesAsync(cancellationToken);
        LogImported(importedUsers.Count, profiles.Count, scores.Count, root);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Imported {Users} accounts, {Profiles} profiles and {Scores} scores from legacy JSON files in {Root}.")]
    private partial void LogImported(int users, int profiles, int scores, string root);

    private static async Task<Dictionary<string, string>> ReadUsersAsync(string path, CancellationToken cancellationToken)
    {
        if (!File.Exists(path))
        {
            return [];
        }

        await using var stream = File.OpenRead(path);
        return await JsonSerializer.DeserializeAsync<Dictionary<string, string>>(stream, JsonOptions, cancellationToken) ?? [];
    }

    private static async Task<List<T>> ReadFolderAsync<T>(string folder, CancellationToken cancellationToken)
    {
        var items = new List<T>();
        if (!Directory.Exists(folder))
        {
            return items;
        }

        foreach (var file in Directory.EnumerateFiles(folder, "*.json", SearchOption.TopDirectoryOnly))
        {
            await using var stream = File.OpenRead(file);
            if (await JsonSerializer.DeserializeAsync<T>(stream, JsonOptions, cancellationToken) is { } item)
            {
                items.Add(item);
            }
        }

        return items;
    }
}
