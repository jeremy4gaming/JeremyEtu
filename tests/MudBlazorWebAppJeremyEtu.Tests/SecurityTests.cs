using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Features.Auth;

namespace MudBlazorWebAppJeremyEtu.Tests;

public sealed class SecurityTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("../auth/users")]
    [InlineData("..\\auth\\users")]
    [InlineData("/absolute")]
    [InlineData("name.json")]
    [InlineData("name\n")]
    public void GameIdsRejectPathsAndInvalidCharacters(string? id)
    {
        Assert.False(GameId.IsValid(id));
    }

    [Theory]
    [InlineData("nebula-run")]
    [InlineData("profile_123")]
    [InlineData("0123456789abcdef")]
    public void GameIdsKeepExistingNames(string id)
    {
        Assert.True(GameId.IsValid(id));
    }

    [Fact]
    public void GameIdsHaveABoundedLength()
    {
        Assert.True(GameId.IsValid(new string('a', 64)));
        Assert.False(GameId.IsValid(new string('a', 65)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("too-short")]
    [InlineData("development-signing-key-change-this-before-production-1234567890")]
    [InlineData("replace-this-development-key-with-a-long-secret-for-production")]
    public void ProductionRejectsMissingWeakOrDevelopmentSigningKeys(string key)
    {
        Assert.False(new GameTokenOptions { SigningKey = key }.HasValidSigningKey(isDevelopment: false));
    }

    [Fact]
    public void DevelopmentAllowsItsOwnKeyAndProductionAcceptsASecureKey()
    {
        Assert.True(new GameTokenOptions
        {
            SigningKey = "development-signing-key-change-this-before-production-1234567890"
        }.HasValidSigningKey(isDevelopment: true));
        Assert.True(new GameTokenOptions
        {
            SigningKey = Convert.ToHexString(RandomNumberGenerator.GetBytes(32))
        }.HasValidSigningKey(isDevelopment: false));
    }

    private static readonly AppUser User = new() { UserName = "player" };

    private static LegacyPasswordHasher NewHasher() => new(Options.Create(new PasswordHasherOptions()));

    [Fact]
    public void PasswordsUseUniqueSaltsAndRejectIncorrectPasswords()
    {
        var hasher = NewHasher();
        var first = hasher.HashPassword(User, "password123");
        var second = hasher.HashPassword(User, "password123");
        Assert.NotEqual(first, second);
        Assert.Equal(PasswordVerificationResult.Success, hasher.VerifyHashedPassword(User, first, "password123"));
        Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(User, first, "incorrect"));
    }

    [Fact]
    public void LegacyPasswordsAreVerifiedAndMarkedForAnUpgrade()
    {
        var hasher = NewHasher();
        var legacy = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("short")));
        Assert.Equal(PasswordVerificationResult.SuccessRehashNeeded, hasher.VerifyHashedPassword(User, legacy, "short"));
        Assert.Equal(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(User, legacy, "incorrect"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not a password hash")]
    [InlineData("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")]
    public void CorruptedPasswordHashesFailWithoutThrowing(string hash)
    {
        Assert.Equal(PasswordVerificationResult.Failed, NewHasher().VerifyHashedPassword(User, hash, "password123"));
    }
}
