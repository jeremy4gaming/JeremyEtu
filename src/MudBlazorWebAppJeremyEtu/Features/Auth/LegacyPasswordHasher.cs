using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace MudBlazorWebAppJeremyEtu.Features.Auth;

/// <summary>
/// Identity's <see cref="PasswordHasher{TUser}"/> plus one-way migration of the oldest accounts,
/// which stored an unsalted SHA-256 hex digest. A successful login makes Identity rehash the
/// password to its standard PBKDF2 format. Remove once no 64-character hashes remain in the database.
/// </summary>
public sealed class LegacyPasswordHasher(IOptions<PasswordHasherOptions> options) : IPasswordHasher<AppUser>
{
    private const int LegacyHexLength = 64;
    private readonly PasswordHasher<AppUser> _inner = new(options);

    public string HashPassword(AppUser user, string password) => _inner.HashPassword(user, password);

    public PasswordVerificationResult VerifyHashedPassword(AppUser user, string hashedPassword, string providedPassword)
    {
        if (string.IsNullOrEmpty(hashedPassword))
        {
            return PasswordVerificationResult.Failed;
        }

        try
        {
            if (hashedPassword.Length == LegacyHexLength)
            {
                var legacyHash = Convert.FromHexString(hashedPassword);
                var suppliedHash = SHA256.HashData(Encoding.UTF8.GetBytes(providedPassword));
                return CryptographicOperations.FixedTimeEquals(legacyHash, suppliedHash)
                    ? PasswordVerificationResult.SuccessRehashNeeded
                    : PasswordVerificationResult.Failed;
            }

            return _inner.VerifyHashedPassword(user, hashedPassword, providedPassword);
        }
        catch (FormatException)
        {
            return PasswordVerificationResult.Failed;
        }
    }
}
