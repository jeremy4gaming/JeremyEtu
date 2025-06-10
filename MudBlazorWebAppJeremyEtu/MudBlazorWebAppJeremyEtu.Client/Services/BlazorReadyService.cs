namespace MudBlazorWebAppJeremyEtu.Client.Services;

public interface IBlazorReadyService
{
    bool IsReady { get; }
    event Action OnReadyChanged;
    Task InitializeAsync();
}

public class BlazorReadyService : IBlazorReadyService
{
    private bool _isReady = false;
    private bool _isInitializing = false;

    public bool IsReady => _isReady;
    public event Action? OnReadyChanged;

    public async Task InitializeAsync()
    {
        if (_isReady || _isInitializing) return;
        
        _isInitializing = true;
        
        // Attendre que le runtime soit complètement chargé
        await Task.Delay(150);
        
        _isReady = true;
        _isInitializing = false;
        OnReadyChanged?.Invoke();
    }
}
