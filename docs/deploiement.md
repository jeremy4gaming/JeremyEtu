# Déploiement

Retour au [README](../README.md).

Le site tourne sur un App Service Windows d’Azure. Envoyer du code lance la CI, jamais une mise en ligne : publier est un geste à part, décrit ici.
Remplacer `<app>` par son nom dans le portail Azure, et ne jamais l’écrire dans le dépôt.

## Publier

Une seule fois, sur la machine qui publie :

- `sudo dotnet workload install wasm-tools` : le moteur .NET envoyé aux navigateurs passe de 1 004 à 473 Ko. Sans lui, la publication marche aussi, en plus
  lourd. C’est ce que fait la CI.
- `az login` : le compte doit avoir accès au site.

Ensuite, passer tous les [contrôles](maintenance.md#contrôles), enregistrer le travail dans un commit, et lancer, depuis la racine :

```sh
dotnet run tools/deploy.cs -- <app> <dossier neuf pour la copie de la base>
```

Le script fait tout, dans cet ordre :

1. Il publie le commit en cours, et vérifie qu’Azure a la version de .NET demandée.
2. Il dit ce qui va changer, puis attend `y`. Jusque-là, rien n’a bougé en ligne : toute autre réponse arrête tout.
3. Il pose `app_offline.htm`, qui arrête le site : Windows garde les DLL ouvertes tant qu’il tourne. Les visiteurs lisent qu’il revient dans une minute.
4. Il copie la base dans le dossier donné, envoie le paquet et retire les fichiers de la version d’avant. Il ne touche jamais aux données.
5. Il retire `app_offline.htm`, même après un échec, et attend que `/health` réponde `Healthy`. Le site est resté fermé une trentaine de secondes.
6. Il avance `main` sur GitHub jusqu’au commit publié : le travail se fait sur `develop`, et `main` est ce qui est en ligne.

**Revenir en arrière** : `git switch --detach <commit>`, puis la même commande. Si une migration sépare les deux versions, remettre aussi la base copiée, avec
la console Kudu, pendant que le site est arrêté. `main` ne recule pas toute seule : elle rejoint le site à la mise en ligne suivante.

## Vérifier

- Les pages `/`, `/echo`, `/projets`, `/sous-le-capot`, `/a-propos`, `/journey`, `/immersive` et `/draw` s’ouvrent, avec une console vide.
- Dans `/sous-le-capot`, « Envoyer au serveur » donne 100 % : la base, les courses et le rejeu marchent.

## Réglages d’Azure

- **.NET 11, 64 bits, WebSockets activés.** Azure fournit .NET : le paquet ne contient que le site.
- **`GameStorage__DataPath`** : `D:\home\data`, hors du site. La base y est créée au premier démarrage, et `tools/deploy.cs` l’y prend.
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
| « Azure does not have … yet », ou 500.31 | Azure n’a pas encore la version de .NET demandée | attendre qu’Azure l’ait, ou revenir à la précédente |
| « There is not enough space on the disk » | les paquets des essais précédents restent dans `D:\local\Temp\zipdeploy` | vider ce dossier avec la console Kudu |
| 503 qui dure | `app_offline.htm` est resté : la connexion s’est coupée pendant la mise en ligne | relancer la commande, ou effacer ce fichier de `site\wwwroot` avec la console Kudu |
