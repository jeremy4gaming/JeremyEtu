using MudBlazorWebAppJeremyEtu.Domain.Scores;

namespace MudBlazorWebAppJeremyEtu.Application.Scores;

public sealed record GetScoresQuery;

public sealed record GetLevelScoresQuery(string LevelId);

public sealed record SubmitScoreCommand(
    string PlayerId,
    string PlayerName,
    string LevelId,
    string LevelName,
    int Attempts,
    int Accuracy,
    int Percentage,
    int Stars);

public sealed class GetScoresHandler(IScoreStore scores) : IQueryHandler<GetScoresQuery, IReadOnlyList<Score>>
{
    public Task<IReadOnlyList<Score>> HandleAsync(GetScoresQuery query, CancellationToken cancellationToken) =>
        scores.GetAllAsync(cancellationToken);
}

public sealed class GetLevelScoresHandler(IScoreStore scores) : IQueryHandler<GetLevelScoresQuery, IReadOnlyList<Score>>
{
    public async Task<IReadOnlyList<Score>> HandleAsync(GetLevelScoresQuery query, CancellationToken cancellationToken)
    {
        var all = await scores.GetAllAsync(cancellationToken);
        return all
            .Where(score => score.LevelId == query.LevelId)
            .OrderByDescending(score => score.Percentage)
            .ThenBy(score => score.Attempts)
            .ToArray();
    }
}

public sealed class SubmitScoreHandler(IScoreStore scores, TimeProvider time) : ICommandHandler<SubmitScoreCommand, Score>
{
    public async Task<Score> HandleAsync(SubmitScoreCommand command, CancellationToken cancellationToken)
    {
        var score = Score.Record(
            Guid.NewGuid().ToString("N"),
            command.PlayerId,
            command.PlayerName,
            command.LevelId,
            command.LevelName,
            command.Attempts,
            command.Accuracy,
            command.Percentage,
            command.Stars,
            time.GetUtcNow());
        await scores.SaveAsync(score, cancellationToken);
        return score;
    }
}
