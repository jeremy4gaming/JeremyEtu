using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using MudBlazorWebAppJeremyEtu.Features.Auth;

namespace MudBlazorWebAppJeremyEtu.Features.Profiles;

internal sealed class ProfileConfiguration : IEntityTypeConfiguration<PlayerProfile>
{
    public void Configure(EntityTypeBuilder<PlayerProfile> builder)
    {
        builder.HasKey(profile => profile.Id);
        builder.Property(profile => profile.Id).HasMaxLength(64);
        builder.Property(profile => profile.DisplayName).IsRequired().HasMaxLength(PlayerProfile.MaxDisplayNameLength);
        builder.Property(profile => profile.Bio).HasMaxLength(PlayerProfile.MaxBioLength);
        builder.Property(profile => profile.UserId).HasMaxLength(450);
        builder.HasIndex(profile => profile.UserId).IsUnique();
        builder.HasIndex(profile => profile.TotalStars);
        builder.HasOne<AppUser>().WithOne().HasForeignKey<PlayerProfile>(profile => profile.UserId).OnDelete(DeleteBehavior.SetNull);
    }
}
