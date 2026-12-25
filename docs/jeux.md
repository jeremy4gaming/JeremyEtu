# Jeux

Retour au [README](../README.md). Deux jeux se jouent dans le navigateur, Horizons et Immersive. Echo est en développement avec Unity, dans son propre
dépôt ; le site ne fait que le présenter.

## Horizons (`/journey`)

Un jeu de glisse en 3D : prendre de la vitesse dans les descentes, sauter au sommet, enchaîner les figures à travers cinq paysages.

- **Commandes** : maintenir `Espace`, le paysage ou le bouton **Sauter** pour plonger et charger le saut, relâcher pour décoller, maintenir en l’air pour
  tourner.
- **Simulation** (`Scripts/journey/runtime/simulation/`) : 120 pas par seconde, sans Three.js ni page. Les tests la font jouer par des robots.
- **Terrain** (`Scripts/journey/terrain/`) : généré à partir d’une graine, par tronçons de 48 mètres libérés après le passage du joueur. Chaque gouffre et
  chaque rocher est vérifié : il existe toujours un saut qui passe.
- **Rendu** (`Scripts/journey/runtime/render.ts`) : WebGPU, ou WebGL 2 quand le navigateur ne l’a pas. Le jeu suit la fréquence de l’écran. Quand
  l’appareil peine, il baisse la résolution, puis les effets (`effects-tier.ts`). La mesure (`Scripts/shared/render-quality.ts`) sert aux deux jeux.
- **Décor** (`Scripts/journey/runtime/scene.ts`) : construit par morceaux, entre lesquels la page répond. Rien n’est dessiné tant qu’il n’est pas complet.
- **Musique** (`Scripts/journey/music/`) : une partition jouée note par note, qui suit la vitesse, le paysage et la tempête.
- **Modèles et sons** : dans `Scripts/journey/models/` et `Scripts/journey/music/samples/`, avec leurs crédits. Les modèles sont écrits par
  `tools/build_journey_assets.py`.
- **Progression** (`Scripts/journey/meta/`) : dans le navigateur, sans compte. La course annonce ce qui s’y passe (`events.ts`) ; missions, défis et succès
  écoutent. Des robots vérifient que chaque mission et chaque défi peut être réussi.
- **Page** (`Islands/Journey/`) : le moteur calcule tout et envoie des messages à Blazor, qui ne fait que les montrer. Rien ne passe de l’un à l’autre pendant
  qu’on joue.
- **Paysages** : un fichier par paysage dans `App_Data/levels/journey/`. Les points `terrain` donnent le profil du sol ; il se répète au-delà de `length`, son
  début et sa fin doivent donc se rejoindre.

## Immersive (`/immersive`)

Une course à un bouton, en 18 niveaux et trois difficultés. Le cube court tout seul ; `Espace`, un clic ou un doigt le fait sauter, et l’appui maintenu
enchaîne les sauts.

- **Règles** (`Scripts/immersive/gameplay.ts`) : des fonctions pures, à 120 pas par seconde. `clock.ts` découpe le temps de chaque image en pas, et `input.ts`
  place chaque appui au pas où il a eu lieu.
- **Rejeu par le serveur** (`Features/Immersive/RaceReplay.cs`) : les mêmes règles en C#, dans le même ordre d’opérations. Le navigateur envoie les pas des sauts et
  le serveur calcule le pourcentage. Il vérifie qu’une course est possible, pas qui l’a jouée.
- **Adversaires** : les joueurs de la même course apparaissent en direct. Quand personne d’autre ne court, trois robots prennent le départ : Pixo tombe
  vers 38 %, Nox vers 70 %, Vega part derrière et va au bout. Ils sont nommés « robot » et ne comptent jamais comme joueurs.
- **Robots** (`search.ts`, `robots.ts`) : leur chemin est cherché avec la physique du joueur, une fois, au chargement de la course.
- **Décor** (`backdrop/`) : trois plans dessinés par le code pour chacun des 12 thèmes, sans image.
- **Rendu** (`runtime/view.ts`) : le réglage du joueur donne l’image la plus fine. L’appareil qui peine en dessine une plus simple, puis sans ombres.
- **Record** : le meilleur pourcentage de chaque course reste dans le navigateur, et se voit sur la piste.

**Changer une règle** : modifier `gameplay.ts` et `RaceReplay.cs` ensemble, puis lancer `npm run races:write`. Les deux langages rejouent
`tests/shared/races.json`, et un écart fait échouer les tests.

**Ajouter une course** : poser son fichier dans `App_Data/levels/immersive/`, un objet par ligne avec son type, sa place et sa couleur. `value` s’y ajoute pour un
tremplin ou un anneau (la vitesse du rebond), un portail (la vitesse ou la taille donnée au cube) et une grande pièce (son numéro). Lancer ensuite
`npm run races:write` : `robots.test.ts` échoue si la course ne peut pas être finie.

## Echo

La page `/echo` (`Components/Pages/EchoPage.razor`) présente le jeu. Ses images (`wwwroot/img/echo/`) sont des rendus de concept faits dans Blender, et annoncés comme
tels partout où elles paraissent.

- Dès que le jeu a ses propres images : les remplacer là, retirer « image de concept » (accueil, Echo, Projets), et mettre une vidéo dans le film de
  l’accueil (`Home.razor`).
- Le jour de la sortie sur itch.io : le bouton « Suivre sur itch.io » devient le lien de téléchargement, et « En développement » disparaît des mêmes pages.
