using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MudBlazorWebAppJeremyEtu.Features.Auth;

namespace MudBlazorWebAppJeremyEtu.Features.Profiles;

public sealed class ProfileConfiguration : IEntityTypeConfiguration<Profile>
{
    public void Configure(EntityTypeBuilder<Profile> builder)
    {
        builder.HasKey(profile => profile.Id);
        builder.Property(profile => profile.Id).HasMaxLength(64);
        builder.Property(profile => profile.DisplayName).IsRequired().HasMaxLength(Profile.MaxDisplayNameLength);
        builder.Property(profile => profile.Bio).HasMaxLength(Profile.MaxBioLength);
        builder.Property(profile => profile.UserId).HasMaxLength(450);
        builder.HasIndex(profile => profile.UserId).IsUnique();
        builder.HasIndex(profile => profile.TotalStars);
        builder.HasOne<AppUser>().WithOne().HasForeignKey<Profile>(profile => profile.UserId).OnDelete(DeleteBehavior.SetNull);
    }
}
