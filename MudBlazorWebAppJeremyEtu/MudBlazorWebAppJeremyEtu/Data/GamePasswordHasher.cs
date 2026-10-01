using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace MudBlazorWebAppJeremyEtu.Data;

public static class GamePasswordHasher
{
    private static readonly PasswordHasher<string> Hasher = new(Options.Create(new PasswordHasherOptions
    {
        IterationCount = 210_000
    }));

    public static string Hash(string userName, string password) => Hasher.HashPassword(userName, password);

    public static PasswordVerificationResult Verify(string userName, string storedHash, string password)
    {
        if (string.IsNullOrEmpty(storedHash)) return PasswordVerificationResult.Failed;

        try
        {
            // Legacy accounts used an unsalted SHA-256 hex digest. A successful
            // login upgrades it to Identity's salted PBKDF2 format without a reset.
            if (storedHash.Length == 64)
            {
                var legacyHash = Convert.FromHexString(storedHash);
                var suppliedHash = SHA256.HashData(Encoding.UTF8.GetBytes(password));
                return CryptographicOperations.FixedTimeEquals(legacyHash, suppliedHash)
                    ? PasswordVerificationResult.SuccessRehashNeeded
                    : PasswordVerificationResult.Failed;
            }

            return Hasher.VerifyHashedPassword(userName, storedHash, password);
        }
        catch (FormatException)
        {
            return PasswordVerificationResult.Failed;
        }
    }
}
