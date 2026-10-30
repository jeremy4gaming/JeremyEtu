# Déploiement

Retour au [README](../README.md).

## Publication Azure

L'application est publiée sur un App Service Windows, avec .NET 10 et WebSockets activés.
Dans les commandes ci-dessous, remplacer `<groupe-de-ressources>` et `<nom-app>` par les valeurs de ton abonnement
(ne pas les versionner, ainsi que l'identifiant d'abonnement ou les profils de publication Visual Studio).
L'offre F1 utilise un worker 32 bits. Le profil `AzureWindows` produit un package autonome
Windows x86 avec .NET / ASP.NET Core 10.0.12, même si le correctif disponible sur la plateforme
Azure est plus ancien. Aucune modification payante de l'offre n'est nécessaire.

Au 2 octobre 2026, Azure n'est pas relié à GitHub : un commit/push déclenche la CI de validation,
**pas un déploiement**. La publication décrite ici est un Zip Deploy explicite.

### Vérifications avant publication

```sh
dotnet restore MudBlazorWebAppJeremyEtu.sln --locked-mode
dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-restore
dotnet test --solution MudBlazorWebAppJeremyEtu.sln -c Release --no-build
dotnet format MudBlazorWebAppJeremyEtu.sln --verify-no-changes --no-restore
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client ci --ignore-scripts
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run lint
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:stack
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:journey
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run test:draw
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client audit
npm --prefix MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client run check:updates
```

Après modification d'un module Journey, exécuter `npm run versions:journey` dans le Client
pour actualiser les empreintes de cache avant les tests et la publication.

### Configuration et données

- Ajouter **`GameToken__SigningKey`** dans les paramètres de l'App Service : clé aléatoire
  d'au moins 32 octets UTF-8, jamais versionnée. L'application refuse de démarrer en
  production sans clé valide ou avec une clé de développement. Une rotation de cette
  clé invalide les anciens JWT et impose une reconnexion.
- La clé locale est uniquement dans `appsettings.Development.json`, qui n'est pas publié.
- Les mots de passe utilisent PBKDF2 avec sel ; un ancien compte SHA-256 est migré à sa
  prochaine connexion réussie, sans changer son mot de passe.
- **Sauvegarder les données Azure `App_Data/auth`, `App_Data/profiles` et `App_Data/scores`
  avant toute publication.** Elles ne doivent jamais provenir du poste de développement.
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
dotnet publish MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj -c Release -p:PublishProfile=AzureWindows -o artifacts/azure-publish
```

Le profil produit un exécutable Windows et un `web.config` IIS pointant vers cet exécutable,
même depuis macOS. Le runtime embarqué évite de dépendre du calendrier de maintenance d'Azure.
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

- Les données runtime du mode Immersive sont stockées sous `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/App_Data`.
- Les niveaux de `App_Data/levels` et `App_Data/journey-levels` sont versionnés et publiés.
- Les dossiers `App_Data/auth`, `App_Data/profiles` et `App_Data/scores` sont exclus de Git **et de la publication**.
- Les captures `.playwright-cli/` et sauvegardes `*.orig` restent locales ; elles ne sont pas supprimées par le nettoyage.

## Retours d'expérience (offre F1)

- **Quota de bande passante** : l'offre F1 limite le trafic sortant à environ 165 Mo par jour. Ne pas
  télécharger de sauvegarde complète du site ni lancer de tests navigateur lourds sur le site en ligne ;
  tester sur un serveur local.
- **Sauvegarde minimale** : seul `App_Data` compte (quelques dizaines de Ko). Via Kudu :
  `GET https://<nom-app>.scm.azurewebsites.net/api/zip/site/wwwroot/App_Data/` avec un jeton
  `az account get-access-token --resource https://management.azure.com/`.
- **Verrou des DLL** : sur Windows, un déploiement échoue en moins d'une seconde si le site tourne.
  Déposer un `app_offline.htm` (`PUT .../api/vfs/site/wwwroot/app_offline.htm`), attendre quelques
  secondes, déployer, puis le supprimer (`DELETE`).
- **Disque plein** : une erreur « There is not enough space on the disk » vient du dossier temporaire
  `D:\local\Temp\zipdeploy`, qui conserve les paquets des tentatives précédentes (plusieurs centaines
  de Mo). Le vider avant de relancer.
- **Paquet** : `dotnet publish ... -p:PublishProfile=AzureWindows`, zip du contenu à la racine, puis
  `az webapp deploy --type zip --clean false --restart false --async true`. Le statut `4` de
  `/api/deployments/latest` signale un succès.
- **Vérification** : tester `/`, `/jeux`, `/projets`, `/contact`, `/mentions-legales`, `/journey`,
  `/immersive`, `/echo`, `/draw`, `/api/journey/levels`, `robots.txt` et `sitemap.xml`, puis comparer le
  contenu de `App_Data` avec la sauvegarde.
