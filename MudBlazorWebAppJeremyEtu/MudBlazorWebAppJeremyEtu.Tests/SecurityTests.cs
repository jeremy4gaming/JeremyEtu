using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using MudBlazorWebAppJeremyEtu.Contracts;
using MudBlazorWebAppJeremyEtu.Data;
using MudBlazorWebAppJeremyEtu.Models;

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
        Assert.False(GameInputValidation.IsValidId(id));
    }

    [Theory]
    [InlineData("nebula-run")]
    [InlineData("profile_123")]
    [InlineData("0123456789abcdef")]
    public void GameIdsKeepExistingNames(string id)
    {
        Assert.True(GameInputValidation.IsValidId(id));
    }

    [Fact]
    public void GameIdsHaveABoundedLength()
    {
        Assert.True(GameInputValidation.IsValidId(new string('a', 64)));
        Assert.False(GameInputValidation.IsValidId(new string('a', 65)));
    }

    [Theory]
    [InlineData(null, "password123")]
    [InlineData("", "password123")]
    [InlineData(" ", "password123")]
    [InlineData("player", null)]
    [InlineData("player", "")]
    public void AuthenticationRejectsMissingFields(string? userName, string? password)
    {
        var request = new AuthRequestDto(userName!, password!);
        Assert.False(GameInputValidation.IsValidAuthRequest(request, registering: true));
        Assert.False(GameInputValidation.IsValidAuthRequest(request, registering: false));
    }

    [Fact]
    public void NewPasswordsHaveAMinimumButOldPasswordsCanStillLogIn()
    {
        var request = new AuthRequestDto("player", "short");
        Assert.False(GameInputValidation.IsValidAuthRequest(request, registering: true));
        Assert.True(GameInputValidation.IsValidAuthRequest(request, registering: false));
        Assert.False(GameInputValidation.IsValidAuthRequest(new("player", new string('p', 257)), registering: false));
        Assert.False(GameInputValidation.IsValidAuthRequest(new(new string('u', 33), "password123"), registering: true));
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

    [Fact]
    public void PasswordsUseUniqueSaltsAndRejectIncorrectPasswords()
    {
        var first = GamePasswordHasher.Hash("player", "password123");
        var second = GamePasswordHasher.Hash("player", "password123");
        Assert.NotEqual(first, second);
        Assert.Equal(PasswordVerificationResult.Success, GamePasswordHasher.Verify("player", first, "password123"));
        Assert.Equal(PasswordVerificationResult.Failed, GamePasswordHasher.Verify("player", first, "incorrect"));
    }

    [Fact]
    public void LegacyPasswordsAreVerifiedAndMarkedForAnUpgrade()
    {
        var legacy = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("short")));
        Assert.Equal(PasswordVerificationResult.SuccessRehashNeeded, GamePasswordHasher.Verify("player", legacy, "short"));
        Assert.Equal(PasswordVerificationResult.Failed, GamePasswordHasher.Verify("player", legacy, "incorrect"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not a password hash")]
    [InlineData("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")]
    public void CorruptedPasswordHashesFailWithoutThrowing(string hash)
    {
        Assert.Equal(PasswordVerificationResult.Failed, GamePasswordHasher.Verify("player", hash, "password123"));
    }
}
