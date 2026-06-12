namespace MudBlazorWebAppJeremyEtu.Models;

public sealed class GameStorageOptions
{
    public string RootPath { get; set; } = "App_Data";
    public string LevelsFolder { get; set; } = "levels";
    public string ProfilesFolder { get; set; } = "profiles";
    public string ScoresFolder { get; set; } = "scores";
    public string AuthFolder { get; set; } = "auth";
}

public sealed class GameTokenOptions
{
    public string Issuer { get; set; } = "MudBlazorWebAppJeremyEtu";
    public string Audience { get; set; } = "MudBlazorWebAppJeremyEtu";
    public string SigningKey { get; set; } = "replace-this-development-key-with-a-long-secret-for-production";
    public int TokenMinutes { get; set; } = 240;
}
