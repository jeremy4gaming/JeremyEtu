using JeremyEtu.Contracts;

namespace JeremyEtu.Tests;

public sealed class GameIdTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("../levels/nebula-run")]
    [InlineData("..\\levels\\nebula-run")]
    [InlineData("/absolute")]
    [InlineData("name.json")]
    [InlineData("name\n")]
    public void PathsAndInvalidCharactersAreRejected(string? id)
    {
        Assert.False(GameId.IsValid(id));
    }

    [Theory]
    [InlineData("nebula-run")]
    [InlineData("level_123")]
    [InlineData("0123456789abcdef")]
    public void NamesOfCoursesAreAccepted(string id)
    {
        Assert.True(GameId.IsValid(id));
    }

    [Fact]
    public void TheLengthIsBounded()
    {
        Assert.True(GameId.IsValid(new string('a', 64)));
        Assert.False(GameId.IsValid(new string('a', 65)));
    }
}
