# Journey Next — audit préalable

Date : 2 octobre 2026. Périmètre de cette première étape : audit, recherche et **maquettes visuelles interactives**, pas livraison du jeu final.

## Architecture constatée

| Élément | Emplacement | Conséquence pour la nouvelle expérience |
| --- | --- | --- |
| Blazor Web App .NET 10 / Interactive Auto | `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/Program.cs`, `Components/App.razor` | Le serveur découvre déjà les pages de l'assembly Client. Aucun changement du point d'entrée nécessaire. |
| Client WebAssembly autonome | `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/Program.cs`, `wwwroot/index.html` | La nouvelle page doit aussi fonctionner sans API Journey, compte ou SignalR. |
| Routage par composants | Client `Routes.razor`, directives `@page` dans `Pages/` | Ajouter `Pages/JourneyNext.razor`, sans remplacer ni rediriger `/journey`. |
| Layout courant | Client `Layout/MainLayout.razor` | Il masque le chrome pour `/journey` et `/immersive`. Utiliser un **layout dédié** pour Next plutôt que modifier cette condition partagée. |
| Bibliothèque UI | MudBlazor 9.11.0, fontes Archivo Black / Space Grotesk | Réutiliser la navigation MudBlazor et les fontes ; HTML sémantique local pour l'interface de jeu. |
| Dépendances navigateur | Client `package.json`, `wwwroot/importmap.json`, serveur `Components/BrowserImportMap.cs` | Réutiliser `three` 0.186.1 via l'import map. Ne pas ajouter un second moteur/CDN versionné dans les modules. |
| Horizons existant | Client `Pages/Journey.razor`, `Pages/Journey.razor.js`, `wwwroot/js/journey/`, `wwwroot/Css/Journey.css` | Jeu de glisse complet, terrain déterministe, progression, audio, présence multijoueur. **Ne pas toucher à ces systèmes.** |
| Autre jeu existant | `/immersive`, `Pages/Immersive.razor*` | Conserver route, API, commandes, modèles et économie. |
| Niveaux actuels | Serveur `App_Data/journey-levels/` + Client `wwwroot/journey-levels/` | Les copies restent identiques. Next a son propre catalogue, sans réutiliser leur schéma de glisse. |
| Ressources actuelles | Client `wwwroot/models/journey/`, `wwwroot/audio/journey/` | Les modèles sont générés ; les échantillons instrumentaux sont attribués CC BY 3.0. Aucune copie nécessaire pour les maquettes originales. |
| Tests | Client `tests/` (Node), projet `MudBlazorWebAppJeremyEtu.Tests` (.NET) | Étendre les tests de routes/ressources et ajouter des tests Next ; conserver la suite Journey. |

Chemins Client relatifs à `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/`.

## Routes retenues

- **`/journey`** : Horizons existant, inchangé.
- **`/immersive`** : expérience existante, inchangée.
- **`/journey-next`** : nouvelle expérience indépendante ; pendant cette étape, atelier des maquettes clairement identifié.
- **`/journey-next/maquettes`** : alias durable de l'atelier, à conserver quand la route principale accueillera le vrai jeu.
- **`/journey-next/index.html`** : même atelier en HTML autonome, sans initialisation de Blazor ni de l'ancien jeu. Peut être servi directement depuis le `wwwroot` Client.

## Isolation et cycle de vie

1. `JourneyNext.razor` ne gère que le chargement, l'erreur/réessai et la destruction d'une instance JavaScript.
2. Les systèmes Next résident exclusivement sous `wwwroot/js/journey-next/`. Aucune importation de `js/journey/` ou des orchestrateurs existants.
3. Une instance possède son canvas, son renderer, son horloge, ses écouteurs, ses ressources GPU et son contexte audio. Aucun singleton de jeu sur `window`.
4. Le CSS est préfixé par `.jn-lab` / `.jn-host`. Aucun changement de `body`, `:root`, des styles Journey ou des variables `--hz-*`.
5. La sauvegarde des réglages de maquette utilise uniquement `journey-next:prototype-settings:v1`. Aucune lecture/écriture de la progression Horizons.
6. Les entrées clavier ne sont actives que dans la scène focalisée. Un menu ou un champ de réglage ne déclenche pas de saut. Les annulations tactiles et la perte de focus libèrent les commandes.
7. Le changement de page détruit RAF, minuteries, ResizeObserver, écouteurs, objets Three.js et audio. Une initialisation achevée après destruction est immédiatement nettoyée.
8. Les seules intégrations partagées sont des **liens supplémentaires** dans l'accueil et la navigation. Le bouton de départ Horizons reste présent.

## État de référence avant modification

- Dépôt propre (`git status --short --branch`), branche `new-net-10`.
- `dotnet build MudBlazorWebAppJeremyEtu.sln --no-restore` : succès, aucun avertissement ni erreur.
- `npm run test:journey` : **437 tests réussis**, aucune défaillance.
- Navigateur Chrome : chargement direct de `/journey`, scène/canvas, prologue puis départ du chapitre I.
- Le lancement serveur doit utiliser l'environnement **Development** pour le test local. Le refus de démarrage en Production sans clé `GameToken__SigningKey` est une protection existante à conserver.
- Le Git système macOS est bloqué par la licence Xcode ; le binaire Git déjà installé dans `/Library/Developer/CommandLineTools/usr/bin/git` permet les contrôles sans changer la configuration de la machine.

## Risques et garde-fous

| Risque | Mesure |
| --- | --- |
| Confondre maquette et jeu fini | Badge de phase permanent, valeurs HUD signalées comme données de démonstration, mouvements scénarisés explicités. Aucune promesse de collisions ou de progression livrée à ce stade. |
| Régression dans Horizons | Ne modifier ni ses pages ni ses modules ni ses niveaux ; comparer les fichiers et réexécuter les tests + un parcours navigateur. |
| CDN / WebGL indisponible | L'interface et une illustration SVG originale restent consultables ; afficher le statut et proposer un réessai 3D. |
| Conflit de routage/static assets | Routes Blazor exactes, HTML autonome avec extension explicite ; tests HTTP des deux accès. |
| Charge GPU de plusieurs maquettes | Un seul renderer réutilisé pour toutes les planches ; densité/pixel ratio bornés ; pas de bloom coûteux ni modèles téléchargés. |
| Audio imposé | Silence par défaut, activation sur geste explicite, volumes distincts, pause lorsque la page est masquée. |
| Décisions visuelles figées trop tôt | Palettes, expériences et annotations déclaratives dans `Catalog.js` ; variantes desktop, portrait et paysage immédiatement consultables. |

Les résultats après livraison sont consignés dans [validation.md](validation.md). Le plan du vrai jeu est dans [roadmap.md](roadmap.md).
