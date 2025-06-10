using Microsoft.AspNetCore.Components;
using MudBlazorWebAppJeremyEtu.Client.Services;

namespace MudBlazorWebAppJeremyEtu.Client.Components;

public abstract class BlazorPageBase : ComponentBase, IDisposable
{
    [Inject] protected IBlazorReadyService BlazorReadyService { get; set; } = default!;

    protected bool IsBlazorReady => BlazorReadyService.IsReady;

    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (firstRender)
        {
            BlazorReadyService.OnReadyChanged += OnBlazorReady;
            await BlazorReadyService.InitializeAsync();
        }
        await base.OnAfterRenderAsync(firstRender);
    }

    private void OnBlazorReady()
    {
        InvokeAsync(StateHasChanged);
    }

    public virtual void Dispose()
    {
        BlazorReadyService.OnReadyChanged -= OnBlazorReady;
    }
}
