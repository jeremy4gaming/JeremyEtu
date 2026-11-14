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
Jardins v6 grise faite (voir ci-dessous) ; attend un essai humain avant de refaire Marées et Orage.

## Défauts connus
- Bande horizontale nette dans la canopée des Jardins (bord haut d'une couche de décor, visible vers y = 100 px à 1280×720). Cause probable : la hauteur d'une couche de `backdrop.json` ; à corriger côté assets (`tools/blender/bd_jardins.py`) ou en la prolongeant.
- Le robot, arrivé au boss de `jardins6` avec peu de vie, meurt contre les ondes (il le bat depuis x=560).

## Reste à faire (ordre conseillé)
1. Jardins v6 grise (E) -> essai humain -> J2.
2. (fait pour Jardins) B2 : peau de terrain des pentes pour Marées et Orage (palettes par thème).
3. D2 salles secrètes. F4 boss Marées/Orage. G, H niveaux v6.
4. J finales rythmées dans la galerie, K3 verrous visibles, K4 défi chronométré, K6 costumes.
5. L animations/modèles Blender, M audio, O mesures réelles. N coopération (option).

## Jardins v6
Fait : `levels/GardensV6.ts`, jouable par `?level=jardins6` (le niveau `jardins` v5 reste inchangé et dans la galerie).
620 m, 9 sections (orée, toboggans, ravine à lianes, tronc à parois, canopée, lanterne, fuite élastique, plané, arène).
Le robot `landingBot` finit sans mort en 98 s. Tests : `tests/echo/echo-gardens-v6.test.ts`. Lianes rendues (corde qui pivote).
**Vu en capture (13/11)** : orée en collines organiques, pente descendante vers la ravine, lianes visibles, tronc à paroi marquée.
B2 fait : `TerrainSkin` dessine les pentes. `?level=jardins6` accepté par `Game.ts`. Reste : essai humain.
D2 fait (`simulation/Rooms.ts`) : portes jumelles franchies en pressant Haut (`intent.y < -0.6`), salle bornée, retour à la porte en cas de mort. Jardins v6 : 2 salles (grotte via la ravine, serre via la lanterne), 10 cages, portes dessinées (cadre sombre + lueur). Salle vue en capture.
Tunnel de glissade fait (rebord haut `slide-ledge` sous le toit `slide-roof`, route facultative).
Manque encore :
(boss à 3 phases fait : script `gardien-v6`, 7 PV, ondes puis Semeurs invoqués puis volée de graines ; le robot le bat depuis x=560 mais, arrivé avec peu de vie, meurt parfois : à jouer à la main), peau de terrain des pentes (B2), 19 avertissements de rythme.
