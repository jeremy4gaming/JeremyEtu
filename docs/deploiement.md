# Déploiement

Retour au [README](../README.md).

## Publication Azure

L'application est publiée sur un App Service Windows, avec .NET 11 et WebSockets activés.
Dans les commandes ci-dessous, remplacer `<groupe-de-ressources>` et `<nom-app>` par les valeurs de ton abonnement
(ne pas les versionner, ainsi que l'identifiant d'abonnement ou les profils de publication Visual Studio).
L'App Service est configuré en **.NET 11 et 64 bits**. Le profil `AzureWindows` produit un package
Windows x64 **autonome** (`SelfContained=true`, runtime embarqué) : au 11 novembre 2026, la plateforme Azure
n'offre que .NET 11.0.0-rc.3 (erreur 500.31 avec un package dépendant du framework), donc le runtime GA 11.0.0
est embarqué. Le serveur utilise le GC workstation non concurrent (`ServerGarbageCollection=false`), adapté à un petit plan.

À vérifier dans le portail Azure : lors du dernier contrôle (2 octobre 2026), Azure n'était pas relié à GitHub.
Un commit/push déclenche la CI de validation, **pas un déploiement**. La publication décrite ici est un Zip Deploy explicite.

### Vérifications avant publication

```sh
dotnet restore MudBlazorWebAppJeremyEtu.slnx --locked-mode
dotnet build MudBlazorWebAppJeremyEtu.slnx -c Release --no-restore
dotnet test --solution MudBlazorWebAppJeremyEtu.slnx -c Release --no-build
dotnet format MudBlazorWebAppJeremyEtu.slnx --verify-no-changes --no-restore
npm --prefix src/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run lint
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:stack
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:journey
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run test:draw
npm --prefix src/MudBlazorWebAppJeremyEtu.Client audit
npm --prefix src/MudBlazorWebAppJeremyEtu.Client run check:updates
```

Les bundles JavaScript (`wwwroot/dist/`) sont générés par Vite pendant `dotnet build` / `dotnet publish` ; Node 26
est requis sur la machine qui publie. Les noms de fichiers sont empreints par la publication, aucune étape manuelle de cache.

### Configuration et données

- Ajouter **`GameToken__SigningKey`** dans les paramètres de l'App Service : clé aléatoire
  d'au moins 32 octets UTF-8, jamais versionnée. L'application refuse de démarrer en
  production sans clé valide ou avec une clé de développement. Une rotation de cette
  clé invalide les anciens JWT et impose une reconnexion.
- La clé locale est uniquement dans `appsettings.Development.json`, qui n'est pas publié.
- Les comptes sont gérés par **ASP.NET Core Identity** (PBKDF2 avec sel, verrouillage après échecs répétés).
- Les comptes, profils et scores sont dans une base **SQLite** (`game.db`). Au démarrage, l'application
  applique les migrations EF Core.
- **Définir `GameStorage__DataPath`** sur un dossier hors du package, par exemple `D:\home\data`
  (la base y sera créée). `GameStorage__ContentPath` reste `App_Data` : il contient les niveaux publiés.
  Pour reprendre les anciennes données, copier `auth/`, `profiles/` et `scores/` dans le dossier de données
  avant le premier démarrage.
- **Sauvegarder `game.db` (et `game.db-wal`) avant toute publication.** Elle ne doit jamais provenir du poste de développement.
- Santé de l'application : `GET /health` (à configurer comme chemin de contrôle d'intégrité dans Azure).
- Ne pas utiliser `--clean true` sur ce site : il peut effacer les données runtime.
  `--clean false` n'est pas une sauvegarde : Zip Deploy peut aussi retirer des fichiers
  présents dans un ancien manifeste de déploiement. Pour un stockage durable à plus
  grande échelle, utiliser un service de données extérieur au dossier de publication.

### Package et déploiement

Authentification Azure CLI si nécessaire :

```sh
az login --use-device-code
```

Publication Release du serveur depuis la racine du dépôt, dans un **dossier de sortie neuf** :

```sh
dotnet publish src/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj -c Release -p:PublishProfile=AzureWindows -o artifacts/azure-publish
```

Le profil produit un exécutable Windows et un `web.config` IIS pointant vers cet exécutable,
même depuis macOS. Le runtime embarqué évite de dépendre du calendrier de maintenance d'Azure.
**Après un changement d'architecture ou de mode (x86 → x64, autonome ↔ dépendant), supprimer les anciennes DLL du
runtime dans `site/wwwroot`** (API VFS de Kudu, `DELETE` avec `If-Match: *`) : `--clean false` les conserve, et un ancien
`hostfxr.dll` x86 provoque l'erreur 500.32 « bitness mismatch ».
Les niveaux Immersive et Journey sont inclus automatiquement. Vérifier que le package ne
contient ni `App_Data/auth`, ni `App_Data/profiles`, ni `App_Data/scores`, ni configuration
de développement. Ne pas réutiliser un ancien dossier qui contiendrait ces fichiers.
Le projet serveur fait échouer la publication si ces fichiers ou des sauvegardes
`*.orig` / `*.rej` sont encore présents dans le dossier de sortie.

Création de l'archive ZIP sous PowerShell :

```powershell
Compress-Archive -Path "artifacts/azure-publish/*" -DestinationPath "artifacts/azure-publish.zip" -Force
```

Sous macOS/Linux, depuis `artifacts/azure-publish`, utiliser `zip -r ../azure-publish.zip .`.
Le contenu publié doit être à la racine du ZIP, sans dossier parent.

Déploiement, après vérification de la clé de production et sauvegarde des données :

Sur Windows/IIS, une DLL chargée peut rester verrouillée même après `az webapp stop`.
Si cela bloque la copie, placer temporairement un `app_offline.htm` dans le dossier
Azure `site/wwwroot` pour arrêter proprement ASP.NET Core, puis attendre la libération
du verrou avant de publier. Retirer impérativement ce fichier après la tentative,
même en cas d'échec, pour remettre le site en ligne. Ne jamais supprimer un fichier
de maintenance préexistant sans en vérifier l'origine.

```sh
az webapp deploy --resource-group <groupe-de-ressources> --name <nom-app> --src-path artifacts/azure-publish.zip --type zip --clean false
```

Vérification rapide :

```sh
az webapp show --resource-group <groupe-de-ressources> --name <nom-app> --query "{state:state, defaultHostName:defaultHostName, httpsOnly:httpsOnly}"
```

Tester aussi `/`, `/journey`, `/immersive`, `/draw` et `/api/journey/levels` ; vérifier le
chargement des modèles, des sons et des modules JavaScript, ainsi que l'absence d'erreurs
dans la console du navigateur.

## Données runtime

- Les comptes, profils et scores sont dans la base SQLite `game.db`, dans `GameStorage:DataPath`.
- Les niveaux sont dans la base SQLite. Les fichiers `App_Data/levels` et `App_Data/journey-levels` (publiés, `GameStorage:ContentPath`) ne servent qu'à l'import initial : un niveau déjà en base n'est jamais réimporté.
- La base `App_Data/*.db*` et les anciens dossiers `App_Data/auth`, `profiles`, `scores` sont exclus de Git **et de la publication**.
- Après un changement de modèle EF Core : `dotnet tool restore` puis
  `dotnet ef migrations add <Nom> --project src/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj --output-dir Infrastructure/Persistence/Migrations`.
  La CI échoue si le modèle et les migrations divergent.
- Les captures `.playwright-cli/` et sauvegardes `*.orig` restent locales ; elles ne sont pas supprimées par le nettoyage.

## Retours d'expérience (acquis sur l'ancienne offre F1)

- **Quota de bande passante** : l'offre F1 limite le trafic sortant à environ 165 Mo par jour. Ne pas
  télécharger de sauvegarde complète du site ni lancer de tests navigateur lourds sur le site en ligne ;
  tester sur un serveur local.
- **Sauvegarde minimale** : seul le dossier de données compte (la base `game.db`, quelques centaines de Ko).
  `GET https://<nom-app>.scm.azurewebsites.net/api/zip/data/` ne contient **pas** les fichiers à la racine de
  `D:\home\data` (dont `game.db`). Télécharger chaque fichier via l'API VFS, avec `game.db-wal` et `game.db-shm` :
  `GET https://<nom-app>.scm.azurewebsites.net/api/vfs/data/game.db`, avec un jeton
  `az account get-access-token --resource https://management.azure.com/`.
- **Verrou des DLL** : sur Windows, un déploiement échoue en moins d'une seconde si le site tourne.
  Déposer un `app_offline.htm` (`PUT .../api/vfs/site/wwwroot/app_offline.htm`), attendre quelques
  secondes, déployer, puis le supprimer : le `DELETE` VFS exige l'en-tête `If-Match: *`, sans lui il répond `412`
  et le site reste en 503.
- **Disque local saturé avec le package autonome (~207 Mo)** : Kudu stocke le zip, l'extrait, puis recopie dans le miroir
  local de `wwwroot` (`D:\local\VirtualDirectory0`) ; avec les fichiers obsolètes d'anciens déploiements, cela dépasse le quota
  local. Remèdes appliqués le 11 novembre 2026 : supprimer les anciens fichiers de `wwwroot` absents du nouveau package (API VFS),
  vider `D:\local\Temp\zipdeploy` (API `/api/command`), puis déployer en **deux zips** (`wwwroot/` seul, puis le reste sans
  `BlazorDebugProxy`) avec `app_offline.htm` en place pendant l'opération.
- **Disque plein** : une erreur « There is not enough space on the disk » vient du dossier temporaire
  `D:\local\Temp\zipdeploy`, qui conserve les paquets des tentatives précédentes (plusieurs centaines
  de Mo). Le vider avant de relancer.
- **Paquet** : `dotnet publish ... -p:PublishProfile=AzureWindows`, zip du contenu à la racine, puis
  `az webapp deploy --type zip --clean false --restart false --async true`. Le statut `4` de
  `/api/deployments/latest` signale un succès.
- **Vérification** : tester `/`, `/jeux`, `/projets`, `/contact`, `/mentions-legales`, `/journey`,
  `/immersive`, `/echo`, `/draw`, `/api/journey/levels`, `robots.txt` et `sitemap.xml`, puis comparer le
  contenu de `App_Data` avec la sauvegarde.
