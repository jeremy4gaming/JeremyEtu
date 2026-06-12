# JeremyEtu

Application web construite avec Blazor Web App, MudBlazor et Three.js. Le dépôt contient une partie serveur qui héberge l'application et un client WebAssembly qui gère l'interface, la navigation et les expériences interactives.

## Aperçu

Le projet sert de base à un site personnel et expérimental. Il combine une page d'accueil, des vues Blazor classiques et des pages plus immersives comme le dessin et la scène Three.js.

## Technologies

- .NET 10
- Blazor Web App
- Blazor WebAssembly
- MudBlazor 9.5.0
- Three.js 0.184.0

## Fonctionnalités

- Interface construite avec MudBlazor
- Navigation entre plusieurs pages
- Scènes interactives Three.js
- Page d'accueil personnalisée
- Structure prête pour ajouter de nouvelles vues et composants

## Démarrage

Lance le projet serveur pour démarrer l'application complète :

```powershell
& "C:\Program Files\dotnet\dotnet.exe" run --project "C:\Users\Jeremy\Documents\GitHub\JeremyEtu\MudBlazorWebAppJeremyEtu\MudBlazorWebAppJeremyEtu\MudBlazorWebAppJeremyEtu.csproj"
```

Pour lancer uniquement le client WebAssembly :

```powershell
& "C:\Program Files\dotnet\dotnet.exe" run --project "C:\Users\Jeremy\Documents\GitHub\JeremyEtu\MudBlazorWebAppJeremyEtu\MudBlazorWebAppJeremyEtu.Client\MudBlazorWebAppJeremyEtu.Client.csproj"
```

## Structure

- `MudBlazorWebAppJeremyEtu/` : projet serveur et point d'entrée principal
- `MudBlazorWebAppJeremyEtu.Client/` : projet client WebAssembly
- `README.md` : description et commandes utiles du dépôt

## Notes

- Le certificat HTTPS de développement peut être approuvé localement avec `dotnet dev-certs https --trust` si nécessaire.
- La solution cible .NET 10 et a été validée avec le SDK 10.0.301.