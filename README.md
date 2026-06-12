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

## Publication Azure

L'application est publiee sur l'App Service Azure `jeremyetu`.

Authentification Azure CLI :

```powershell
& "C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd" login --use-device-code
```

Publication Release du projet serveur :

```powershell
Set-Location "C:\Users\Jeremy\Documents\GitHub\JeremyEtu\MudBlazorWebAppJeremyEtu\MudBlazorWebAppJeremyEtu"
dotnet publish ".\MudBlazorWebAppJeremyEtu.csproj" -c Release -o ".\bin\Release\net10.0\azure-publish"
```

Copie du niveau de demonstration Immersive dans le package publie :

```powershell
$publishRoot = ".\bin\Release\net10.0\azure-publish"
$target = Join-Path $publishRoot "App_Data\levels"
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item ".\App_Data\levels\nebula-run.json" -Destination $target -Force
```

Creation de l'archive zip de deploiement :

```powershell
$zipPath = ".\bin\Release\net10.0\azure-publish.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path ".\bin\Release\net10.0\azure-publish\*" -DestinationPath $zipPath -Force
```

Deploiement sur l'App Service :

```powershell
& "C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd" webapp deploy --resource-group jeremyetu_group --name jeremyetu --src-path "C:\Users\Jeremy\Documents\GitHub\JeremyEtu\MudBlazorWebAppJeremyEtu\MudBlazorWebAppJeremyEtu\bin\Release\net10.0\azure-publish.zip" --type zip --clean true
```

Verification rapide :

```powershell
& "C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd" webapp show --resource-group jeremyetu_group --name jeremyetu --query "{state:state, defaultHostName:defaultHostName, httpsOnly:httpsOnly}"
```

## Donnees runtime

- Les donnees runtime du mode Immersive sont stockees sous `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/App_Data`.
- Seuls les fichiers de `App_Data/levels` doivent rester versionnes.
- Les dossiers `App_Data/auth`, `App_Data/profiles` et `App_Data/scores` sont ignores pour eviter de pousser des comptes, profils et scores locaux.