# Journal d'exécution du plan Echo (à relire en cas de coupure)

Plan : [plan-plateforme.md](plan-plateforme.md). Ce journal dit où l'on en est et par quoi reprendre. Mis à jour à chaque commit significatif.

## Commandes de contrôle (depuis `src/MudBlazorWebAppJeremyEtu.Client/`)
`npm run typecheck && npm run lint && npm run test:echo && npm run test:stack` — doit tout passer avant un commit.
`npm run format` avant de commiter. Tout nouveau fichier de test s'ajoute au script `test:echo` de `package.json`.
Pour voir le jeu : `npm run build`, puis `python3 -m http.server 5182 --directory wwwroot`, page `/echo/game.html?level=jardins&debug&x=100`.
Le navigateur met les scripts en cache : utiliser `page.route('**/*', r => r.continue())` dans Playwright pour recharger.

## Fait (tous commités, 239 tests verts au 13/11/2026)
Pentes (`surfaceAt`, `slope`), glissade, accroche de rebord, lianes, eau/nage/marée, vent, plateformes commandées,
frappes en mouvement, caméra par zones, lintLevel, jalons par zone/arrivée/fosses, flightPath, six ennemis,
boss par scripts, poursuites v2, progression (prisonniers, coupe, déblocages, mort rend les éclats).
Détail et écarts : tableau « État d'avancement » du plan.

## En cours
Jardins v6 en version grise (chantier E) : voir section « Jardins v6 » ci-dessous.

## Reste à faire (ordre conseillé)
1. Jardins v6 grise (E) -> essai humain -> J2.
2. B2 rendu des pentes (peau de terrain `TerrainSkin.ts`, tous les thèmes).
3. D2 salles secrètes. F4 boss Marées/Orage. G, H niveaux v6.
4. J finales rythmées dans la galerie, K3 verrous visibles, K4 défi chronométré, K6 costumes.
5. L animations/modèles Blender, M audio, O mesures réelles. N coopération (option).

## Jardins v6
(état noté ici au fil de l'eau)
