# Déploiement

Retour au [README](../README.md).

Le site tourne sur un App Service Windows d’Azure. Envoyer du code lance la CI, jamais une mise en ligne : publier est un geste à part, décrit ici.
Remplacer `<groupe>` et `<app>` par les noms du portail Azure, et ne jamais les écrire dans le dépôt.

## Avant de publier

1. Passer tous les [contrôles](maintenance.md#contrôles).
2. Vérifier qu’Azure a la version de .NET demandée par `Directory.Packages.props`, avec `dotnet --list-runtimes` dans la console Kudu. Sinon le site répond 500.31.
3. Enregistrer le travail dans un commit : sa révision signe les copies que les navigateurs gardent pour s’ouvrir sans réseau.
4. Installer une fois `wasm-tools` sur la machine qui publie : `sudo dotnet workload install wasm-tools`. Le moteur .NET envoyé aux navigateurs passe de 1 004 à
   473 Ko. Sans lui, la publication marche aussi, en plus lourd ; c’est le cas de la CI.
5. Sauvegarder les données : `game.db`, et avec lui `game.db-wal` et `game.db-shm`, qui n’existent que si le site est éveillé.

```sh
TOKEN=$(az account get-access-token --resource https://management.azure.com/ --query accessToken --output tsv)
KUDU=https://<app>.scm.azurewebsites.net/api/vfs
curl --fail --header "Authorization: Bearer $TOKEN" "$KUDU/data/game.db" --output game.db
```

## Publier

Toujours dans un dossier neuf : la publication échoue si elle y trouve une base ou un réglage de développement.

```sh
rm -rf artifacts/azure-publish artifacts/azure-publish.zip
dotnet publish src/JeremyEtu/JeremyEtu.csproj -c Release -p:PublishProfile=AzureWindows -o artifacts/azure-publish
(cd artifacts/azure-publish && zip -qr ../azure-publish.zip .)
```

Windows garde les DLL du site ouvertes tant qu’il tourne. Un fichier `app_offline.htm` l’arrête proprement le temps de la copie :

```sh
echo '<!DOCTYPE html><meta charset="utf-8"><title>Jeremy Lab</title><p>Le site revient dans une minute.</p>' > artifacts/app_offline.htm
curl --fail --request PUT --header "Authorization: Bearer $TOKEN" --header 'If-Match: *' --upload-file artifacts/app_offline.htm "$KUDU/site/wwwroot/app_offline.htm"
sleep 10
az webapp deploy --resource-group <groupe> --name <app> --src-path artifacts/azure-publish.zip --type zip --clean false
curl --fail --request DELETE --header "Authorization: Bearer $TOKEN" --header 'If-Match: *' "$KUDU/site/wwwroot/app_offline.htm"
```

Le retirer même si la publication échoue : tant qu’il est là, le site répond 503. Ne jamais passer `--clean true`, qui peut effacer les données.

## Vérifier

- `/health` répond `Healthy`.
- Les pages `/`, `/echo`, `/projets`, `/sous-le-capot`, `/a-propos`, `/journey`, `/immersive` et `/draw` s’ouvrent, avec une console vide.
- Dans `/sous-le-capot`, « Envoyer au serveur » donne 100 % : la base, les courses et le rejeu marchent.

## Réglages d’Azure

- **.NET 11, 64 bits, WebSockets activés.** Azure fournit .NET : le paquet ne contient que le site.
- **`GameStorage__DataPath`** : un dossier hors du site, par exemple `D:\home\data`. La base y est créée au premier démarrage.
- **Contrôle d’intégrité** : `/health`.
- **Aucun secret** : le site n’a ni compte, ni clé, ni mot de passe.

## Données

- Tout est dans la base SQLite `game.db` : scores, courses et paysages. Au démarrage, le site applique les migrations EF Core.
- Les courses et les paysages viennent des fichiers de `App_Data/`. Le site les importe de nouveau dès que l’un d’eux change.
- Après un changement du modèle :

```sh
dotnet tool restore
dotnet ef migrations add <Nom> --project src/JeremyEtu/JeremyEtu.csproj --output-dir Infrastructure/Persistence/Migrations
```

## Pannes déjà rencontrées

| Ce qui se passe | Pourquoi | Que faire |
| --- | --- | --- |
| 500.31 | Azure n’a pas encore la version de .NET demandée | attendre qu’Azure l’ait, ou revenir à la précédente |
| 500.32, « bitness mismatch » | d’anciennes DLL de .NET, en 32 bits, sont restées dans `site/wwwroot` | les effacer : `--clean false` garde tout |
| La publication échoue en moins d’une seconde | le site tourne et garde ses DLL ouvertes | `app_offline.htm`, comme plus haut |
| « There is not enough space on the disk » | les paquets des essais précédents restent dans `D:\local\Temp\zipdeploy` | vider ce dossier avec la console Kudu |
| 412 en effaçant un fichier par l’API | l’en-tête `If-Match: *` manque | l’ajouter |
| La sauvegarde par `/api/zip/data/` n’a pas la base | elle oublie les fichiers posés à la racine de `data` | les prendre un par un, comme plus haut |
