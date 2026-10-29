# Validation — première livraison Journey Next

Date : 2 octobre 2026. Livrable validé : **atelier de sept maquettes interactives**, et non cinq niveaux jouables terminés.

## Résultats automatisés

| Contrôle | Résultat |
| --- | --- |
| `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-restore` | Succès, 0 erreur / 0 avertissement. |
| `dotnet test --solution MudBlazorWebAppJeremyEtu.sln -c Release --no-build` | **74 réussis**, 0 défaillance. Routes Next + alias et ressources statiques ajoutées aux tests HTTP/ETag existants. |
| `dotnet format MudBlazorWebAppJeremyEtu.sln --verify-no-changes --no-restore` | Succès. |
| Client `npm run lint` | Succès, Oxlint sans avertissement. |
| Client `npm run test:journey-next` | **25 réussis** : maquettes, isolation, palettes, plans seedés, transport, réglages, remappage, ZQSD/AZERTY, joystick, géométrie, musique et destruction audio. |
| Client `npm run test:journey` | **437 réussis**, 0 défaillance : anciens contrôles, terrain, sauts, collisions, musique, progression, caméra et empreintes des modules. |
| Client `npm run test:stack` | **9 réussis**, 0 défaillance : import map, verrouillage des dépendances et règles de lint. |
| Client `npm run test:draw` | **3 réussis**, 0 défaillance. |
| `git diff --check` | Succès. |

Un premier contrôle d'ETag a été lancé avec des fichiers JavaScript modifiés **après** la compilation. La reconstruction du manifeste statique avec les sources finales a corrigé ce décalage ; les 74 tests HTTP/backend passent ensuite sans changer le test ni le middleware. Construire les sources courantes avant le contrôle `--no-build` et ne pas les éditer pendant cette vérification.

## Navigateur Chrome — HTML autonome et page Blazor

Le même script `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/tests/journey-next.browser.js` a été exécuté avec succès sur :

- `http://localhost:5182/journey-next/index.html` : serveur statique, **sans Blazor ni ancien jeu** ;
- `http://localhost:5191/journey-next` : application Blazor réelle, initialisation/interop de l'instance et ressources de production Release.

Huit groupes vérifiés sur **les deux accès** :

1. Déplacement ZQSD, libération des touches et commandes limitées à la scène focalisée.
2. Remappage F → K, rejet d'un conflit, annulation par Échap, persistance après rechargement et réaction du premier Ronceur.
3. Frappe au clic gauche dans la scène, sans frappe provoquée par les menus ou réglages.
4. Trois mondes musicaux, frise de huit temps, activation de Web Audio, gel/reprise du transport et retour au silence.
5. Nouvelle graine/paliers infinis, trois chapitres d'histoire, pause/bilan et navigation de réessai.
6. **390 × 844** : vrais événements tactiles Chromium simultanés (joystick + saut maintenu), passage au plané, `touchCancel` et aucune commande restant bloquée.
7. **844 × 390** : paysage, commandes séparées, boutons ≥ 56 px et absence de débordement horizontal de la page.
8. Aperçu immersif couvrant le viewport, rotation automatique paysage → portrait et sortie vers l'atelier.

Résultat : **un seul canvas**, aucune requête vers `js/journey/`, `Pages/Journey.razor.js`, l'API Journey ou le hub pendant l'atelier ; **aucune exception JavaScript non capturée** dans ces parcours.

### Régression réelle de Horizons

Parcours Next → `/journey` → accueil → Next effectué dans l'application. Horizons charge sa scène et son niveau, démarre, conserve la charge de saut avec Espace puis le décollage au relâchement ; pause/reprise vérifiées. Une course de référence est restée active jusqu'à **833 m** avant le retour vers l'accueil. Au retour dans Next : un seul canvas et diagnostic global de Horizons correctement détruit. Aucune erreur JavaScript observée.

Les fichiers `Pages/Journey.razor*`, `wwwroot/js/journey/`, `Css/Journey.css`, les niveaux et les pages/runtime Immersive n'ont **aucune modification**. Les points d'entrée globaux et `MainLayout.razor` sont inchangés. Les seules intégrations partagées sont des liens supplémentaires accueil/navigation, le script de test et ses vérifications CI.

## Consultation et reproduction

```sh
# Application complète, environnement de développement uniquement
dotnet run --project MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj --launch-profile http

# Atelier seul, sans lancer Horizons ni Blazor
python3 -m http.server 5182 --directory MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/wwwroot

# Vérification navigateur, dans une session privée dédiée
playwright-cli -s=next-qa open http://localhost:5191/journey-next --browser=chrome
playwright-cli -s=next-qa --raw run-code --filename=MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/tests/journey-next.browser.js
```

Les captures de revue locales se trouvent dans `artifacts/` ; elles ne sont pas des assets de jeu. Les images/frames Rayman examinés restent dans le dossier temporaire approuvé hors du dépôt, avec leurs sources documentées dans [video-study.md](video-study.md).

## Limites restant à lever

- Il n'existe pas encore de moteur de plateforme libre avec collisions, dommages/IA, checkpoints et score réel, ni les cinq niveaux complets. Les réactions d'ennemis sont des interactions d'aperçu ; le rebond au mur est une pose scénarisée.
- Le transport et les partitions sont des **esquisses originales** ; les durées de niveau sont des intentions. Pas de bande-son de production finalisée ou de calibration de latence livrée.
- Les contrôles tactiles sont vérifiés par émulation **avec vrais événements multitouch**, pas sur téléphone physique. Tests sur iPhone/Android, Safari mobile, manette réelle et sessions de 30 minutes restent nécessaires.
- Les compteurs de dessin/mémoire des scènes consultées restent bornés, mais aucune garantie de 60 i/s sur tous les appareils n'est donnée. Voir [roadmap.md](roadmap.md) pour les portes de qualité du premier vrai niveau.
- Aucun déploiement Azure, commit ou push n'a été effectué dans cette tâche.
