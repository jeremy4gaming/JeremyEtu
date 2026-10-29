namespace MudBlazorWebAppJeremyEtu.Domain.Scores;

public sealed class Score
{
    public const int MaxPlayerIdLength = 64;
    public const int MaxPlayerNameLength = 32;
    public const int MaxLevelNameLength = 128;
    public const int MaxAttempts = 10000;
    public const int MaxStars = 10;

    private Score(
        string id,
        string playerId,
        string playerName,
        string levelId,
        string levelName,
        int attempts,
        int accuracy,
        int percentage,
        int stars,
        DateTimeOffset completedAtUtc,
        bool isVerified)
    {
        Id = id;
        PlayerId = playerId;
        PlayerName = playerName;
        LevelId = levelId;
        LevelName = levelName;
        Attempts = attempts;
        Accuracy = accuracy;
        Percentage = percentage;
        Stars = stars;
        CompletedAtUtc = completedAtUtc;
        IsVerified = isVerified;
    }

    public string Id { get; }
    public string PlayerId { get; }
    public string PlayerName { get; }
    public string LevelId { get; }
    public string LevelName { get; }
    public int Attempts { get; }
    public int Accuracy { get; }
    public int Percentage { get; }
    public int Stars { get; }
    public DateTimeOffset CompletedAtUtc { get; }
    public bool IsVerified { get; }

    public static Score Record(
        string id,
        string playerId,
        string playerName,
        string levelId,
        string levelName,
        int attempts,
        int accuracy,
        int percentage,
        int stars,
        DateTimeOffset completedAtUtc)
    {
        if (!GameId.IsValid(levelId))
        {
            throw new DomainRuleException("Identifiant de niveau invalide.");
        }

        if (string.IsNullOrWhiteSpace(playerName) || playerName.Length > MaxPlayerNameLength)
        {
            throw new DomainRuleException("Le nom du joueur doit contenir entre 1 et 32 caractères.");
        }

        if (string.IsNullOrWhiteSpace(playerId) || playerId.Length > MaxPlayerIdLength)
        {
            throw new DomainRuleException("Identifiant du joueur invalide.");
        }

        if (string.IsNullOrWhiteSpace(levelName) || levelName.Length > MaxLevelNameLength)
        {
            throw new DomainRuleException("Le nom du niveau doit contenir entre 1 et 128 caractères.");
        }

        if (attempts is < 0 or > MaxAttempts || accuracy is < 0 or > 100 || percentage is < 0 or > 100 || stars is < 0 or > MaxStars)
        {
            throw new DomainRuleException("Les statistiques de partie sont hors limites.");
        }

        // Scores d'invités acceptés mais jamais marqués comme vérifiés.
        return new Score(id, playerId, playerName, levelId, levelName, attempts, accuracy, percentage, stars, completedAtUtc, isVerified: false);
    }

    public static Score Restore(
        string id,
        string playerId,
        string playerName,
        string levelId,
        string levelName,
        int attempts,
        int accuracy,
        int percentage,
        int stars,
        DateTimeOffset completedAtUtc,
        bool isVerified) =>
        new(id, playerId, playerName, levelId, levelName, attempts, accuracy, percentage, stars, completedAtUtc, isVerified);
}
