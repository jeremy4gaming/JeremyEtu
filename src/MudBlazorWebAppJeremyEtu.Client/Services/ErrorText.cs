namespace MudBlazorWebAppJeremyEtu.Client.Services;

internal static class ErrorText
{
    public static string FirstLine(string message)
    {
        var line = message.AsSpan();
        var end = line.IndexOf('\n');
        return end < 0 ? message : line[..end].ToString();
    }
}
