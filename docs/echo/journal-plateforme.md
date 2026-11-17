# Journal d'exécution du plan Echo (à relire en cas de coupure)

Plan : [plan-plateforme.md](plan-plateforme.md). Ce journal dit où l'on en est et par quoi reprendre. Mis à jour à chaque commit significatif.

## Commandes de contrôle (depuis `src/MudBlazorWebAppJeremyEtu.Client/`)
`npm run typecheck && npm run lint && npm run test:echo && npm run test:stack` — doit tout passer avant un commit.
`npm run format` avant de commiter. Tout nouveau fichier de test s'ajoute au script `test:echo` de `package.json`.
Pour voir le jeu : `npm run build`, puis `python3 -m http.server 5182 --directory wwwroot`, page `/echo/game.html?level=jardins&debug&x=100`.
Le navigateur met les scripts en cache : utiliser `page.route('**/*', r => r.continue())` dans Playwright pour recharger.

## Fait (15/11/2026, 267 tests verts)
Moteur : voir le tableau « État d'avancement » du plan.
Niveaux : les trois v6 sont dans la galerie (`jardins`, `marees`, `orage`) ; v5 en `jardins5`, `marees5`, `orage5`.
Écrits avec `levels/Draft.ts` (flat, slopeTo, dip, pool, wall, step, root, rope, wheel, blink, wind, jet, lever…).
Robot : nage, glisse sous les racines et dans les Pinceurs, se balance, se rétablit, attend le tempo des jets,
Sauteurs et planches d'éclair, saute les ondes de boss en tenant le saut, renvoie les graines, recule en fin d'étourdissement.
Rendu ajouté : eau et marée, crue montante, vent en rafales, lianes et portes peintes, teinte des boss empruntés.

## Fait le 17/11
- Étape de boss `flood` (eau d'arène montée/vidée à vitesse fixe) ; Vanne-mère phase 2 à la nage (Sauteurs, boulets en cloche), phase 3 au sec. Vu en jeu.
- Les invocations d'un boss disparaissent à sa chute, à la vidange et à la réapparition (`dismissSummons`).
- Barre de vie : nom et consigne propres à chaque boss et à l'étape jouée (`bossLabel`).
- `?debug` expose `__echoDebug.state()` (l'outil de navigation l'atteint par une balise `<script>` injectée).
- Médailles de Marées recalées (or 170 s).
- Étape `rise` et tirs visés (`aim`, pente bornée à 0,42) : le Cœur de l'orage plane à 3,2 m en dernière phase, on l'abat en renvoyant ses tirs, puis il retombe et vacille. Vu en jeu.
- Parade des projectiles plus généreuse que le coup (jusqu'à 0,6 m au-dessus de la tête, 0,5 m plus loin) ; un tir renvoyé remonte vers son lanceur.
- Un boss ne prend qu'un tir renvoyé par 1,5 s : une salve renvoyée vaut un point (avant, quatre points d'un coup sautaient sa dernière phase).
- Médailles d'Orage recalées (or 150 s).

## En cours
Essai humain des trois niveaux v6 (manette et clavier), puis corrections notées avec leur `x`.

## Défauts connus
- Bande horizontale nette dans la canopée des Jardins (bord d'une couche de décor). À corriger côté assets.
- Vanne-mère et Cœur de l'orage : modèle du Gardien teinté. Arène inondée faite (17/11) ; dernière phase du Cœur « il s'élève » faite (17/11), mais pas une vraie ascension en tour.
- Avertissements de rythme (`lintLevel`, règle flat-run) : 9 à 12 par niveau v6, surtout les arènes plates.
- Pendant le développement, ouvrir le jeu avec `&mute`.

## Reste à faire (ordre conseillé)
1. Essai humain des trois v6 ; recaler médailles (`levels/Medals.ts`) sur de vrais temps.
2. F4 complet : modèles propres et phases spéciales des boss de Marées et d'Orage.
3. J finales rythmées dans la galerie, K3 verrous visibles, K4 défi chronométré, K6 costumes.
4. L animations (Slide, Swing, Swim…), M audio des nouveaux verbes, O mesures sur matériel réel. N coopération (option).
