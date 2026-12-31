# Jeux

Retour au [README](../README.md). Deux jeux se jouent dans le navigateur, Horizons et Immersive. Echo se fait avec Unity, dans son propre
dépôt. Le site ne fait que le présenter.

## Horizons (`/journey`)

Un jeu de glisse en 3D : prendre de la vitesse dans les descentes, sauter au sommet, enchaîner les figures à travers cinq paysages.

- **Commandes** : maintenir `Espace`, le paysage ou le bouton **Sauter** pour plonger et charger le saut, relâcher pour décoller, maintenir en l’air pour
  tourner. `Échap` met en pause.
- **Simulation** (`Scripts/journey/runtime/simulation/`) : 120 pas par seconde, sans Three.js ni page. Les tests la font jouer par des robots.
- **Terrain** (`Scripts/journey/terrain/`) : généré à partir d’une graine, par tronçons de 48 mètres libérés après le passage du joueur. Chaque gouffre et
  chaque rocher est vérifié : il existe toujours un saut qui passe.
- **Rendu** (`Scripts/journey/runtime/render.ts`) : WebGPU, ou WebGL 2 quand le navigateur ne l’a pas. Le jeu suit la fréquence de l’écran. Quand
  l’appareil peine, il baisse la résolution, puis les effets (`effects-tier.ts`). La mesure (`Scripts/shared/render-quality.ts`) sert aux deux jeux.
- **Décor** (`Scripts/journey/runtime/scene.ts`) : construit par morceaux, entre lesquels la page répond. Rien n’est dessiné tant qu’il n’est pas complet.
- **Musique** (`Scripts/journey/music/`) : un orchestre joué note par note, un thème par paysage. La partition regarde la route devant la planche (`road.ts`) :
  elle s’allège pendant un saut, retombe sur un temps quand la planche touche le sable, monte avec les dunes et change de partie à chaque horizon. La
  vitesse et les enchaînements font entrer les instruments, la tempête ajoute les siens.
- **À pleine vitesse, l’orchestre danse** (`music/dance.ts`) : une grosse caisse sur chaque temps, des claps, une basse, et les notes tenues qui
  s’effacent à chaque coup (`breathe` dans `mix-bus.ts`). Un saut coupe la grosse caisse, la réception la ramène.
- **Thèmes** (`music/themes/`) : une partition écrite en texte, les accords, la mélodie et son contrechant, puis qui joue quoi et à partir de quand. Un test
  refuse une note hors de la gamme, ou trop loin d’un enregistrement.
- **Instruments** (`music/bank/`) : 47 pupitres. 40 viennent de VSCO 2 Community Edition, dans le domaine public. Leurs auteurs demandent un crédit, il
  est dans les mentions légales et à la fin du Voyage. Les 7 autres, guitare, synthés et percussions de danse, sont ceux d’Immersive, enregistrés par
  l’outil. La page ne les charge que si le son est activé, au premier appui : ils font les deux tiers du poids du jeu, et un simple curieux ne les
  entendra pas.
- **Modèles** (`Scripts/journey/models/`) : écrits par `tools/build_journey_assets.py`. Leur matière, laine ou pierre, est calculée par le navigateur
  (`model-surfaces.ts`) : c’est surtout du bruit, qu’aucun format d’image ne sait réduire.
- **Progression** (`Scripts/journey/meta/`) : dans le navigateur, sans compte. La course annonce ce qui s’y passe (`events.ts`), et les missions, les
  défis et les succès écoutent. Des robots vérifient que chaque mission et chaque défi peut être réussi.
- **Page** (`Islands/Journey/`) : le moteur calcule tout et envoie des messages à Blazor, qui ne fait que les montrer, à la pause et à la fin. L’écran titre
  présente un lieu à la fois, avec son paysage derrière. Un lieu fermé dit ce qui l’ouvre.
- **Touches** (`runtime/input/shortcuts.ts`) : la page n’en écoute aucune. Un bouton déclare la sienne (`aria-keyshortcuts`) et le script le presse : ce
  qu’annonce un lecteur d’écran est ce qui marche.
- **En course** (`runtime/hud.ts`) : un nombre, la route qui reste, une ligne de message et la dernière figure. Le script écrit tout lui-même, et .NET
  n’entend parler de rien.
- **Paysages** : un fichier par paysage dans `App_Data/levels/journey/`. Les points `terrain` donnent le profil du sol. Il se répète au-delà de `length`, donc
  son début et sa fin doivent se rejoindre.

## Immersive (`/immersive`)

Une course à un bouton, au rythme de la musique : 18 courses, chacune sur sa chanson, en trois difficultés. Tout avance seul. `Espace`, un clic ou un
doigt fait le reste, et l’appui change de sens avec le véhicule :

| Véhicule | L’appui |
| --- | --- |
| Cube | saute, enchaîne les sauts si on maintient, et prend un anneau en l’air |
| Vaisseau | monte tant qu’on le maintient |
| Balle | passe du sol au plafond, et retour |
| Flèche | monte en diagonale, et redescend dès qu’on relâche |
| Soucoupe | rebondit en l’air, autant de fois qu’on veut |
| Éclair | passe d’un coup sur la surface d’en face |

La route aussi change la partie : un tremplin lance qui roule dessus, un anneau lance qui appuie en passant, et les bleus retournent la gravité avant de
lancer. Un portail donne un véhicule, une vitesse, une taille ou un sens de gravité.

- **Règles** (`Scripts/immersive/gameplay.ts`) : des fonctions pures, qui comptent en temps de la chanson et jamais en secondes. Un temps vaut 60 pas, un
  saut dure un temps : chaque atterrissage tombe donc sur la musique. `clock.ts` découpe le temps de chaque image en pas, et place chaque appui au pas où
  il a eu lieu.
- **Musique** (`Scripts/immersive/music/`) : aucun fichier audio. Une chanson est une partition (`songs.ts`), jouée par un style (`bands.ts`) et ses
  instruments (`patches.ts`, `synth/`). Un worker la calcule, mesure par mesure, pendant que le joueur choisit sa course. `player.ts` la garde calée sur
  ce que l’écran montre.
- **Courses** (`tools/courses/`) : elles s’écrivent comme leur chanson, un signe par demi-temps, et suivent sa forme mesure pour mesure (`scores.ts`).
  Chacune amène sa nouveauté. L’outil joue d’abord la partie en rythme, puis pose autour les pièges, les tours, les plateformes et les tunnels. Chacun
  laisse à l’appui la marge de sa difficulté, de 210 ms pour la plus facile à 85 ms pour la plus dure. Il rejoue ensuite la course finie : au moindre
  écart avec la partie de départ, il la refuse.
- **Rejeu par le serveur** (`Features/Immersive/RaceReplay.cs`) : les mêmes règles en C#, dans le même ordre d’opérations. Le navigateur envoie les pas où
  le bouton a bougé et le serveur calcule le pourcentage. Il vérifie qu’une course est possible, pas qui l’a jouée.
- **Classement** (`ScoreEndpoints.cs`) : le meilleur passage de chaque joueur, sur la course telle qu’elle est. Un score garde la version de sa course
  (`Course.Version`) : dès qu’un obstacle bouge, le classement repart tout seul, et les scores d’avant restent dans la base.
- **Adversaires** : les joueurs de la même course apparaissent en direct. Quand personne d’autre ne court, trois robots prennent le départ : Pixo tombe
  vers 38 %, Nox vers 70 %, Vega part un temps derrière et va au bout. Le menu les annonce comme des robots, et ils ne comptent jamais comme joueurs.
- **Robots** (`search.ts`, `robots.ts`) : leur chemin est cherché avec la physique du joueur, une fois, au chargement de la course.
- **Menu** (`Islands/Immersive/`) : une course à la fois, que le dernier robot joue derrière, sur sa chanson. La page ne garde rien : elle montre l’état
  que le moteur lui envoie (`runtime/sync.ts`) à chaque départ, arrêt et fin.
- **En course** (`runtime/hud.ts`) : la piste du haut porte le joueur, ses adversaires et son record. Le script l’écrit lui-même, image par image, et .NET
  n’entend parler de rien. Après un raté, l’essai suivant part seul. Si le joueur n’a touché à rien, le jeu l’attend.
- **Décor** (`backdrop/`, `light.ts`) : trois plans dessinés par le code pour chacun des 12 thèmes, sans image. La chanson les éclaire. L’éclat des temps
  reste sous trois par seconde, et disparaît avec les effets réduits.
- **Couleurs** (`themes.ts`, `meshes/paint.ts`) : la teinte tourne à chaque partie de la chanson, d’un coup quand elle éclate. Le paysage, les murs et les
  lampes la suivent. Les dangers, les tremplins, les anneaux et les portails gardent la leur, pour se lire d’un coup d’œil.
- **Rendu** (`meshes/stage.ts`, `runtime/view.ts`) : tout ce qui ne bouge pas est fusionné par tronçons de 32 unités, en trois matières au plus. Ce qui
  arrive monte à sa place au bord droit de l’écran et la quitte au bord gauche, sauf pour qui demande moins de mouvement. Le réglage du joueur donne
  l’image la plus fine. L’appareil qui peine en dessine une plus simple, puis sans ombres.
- **Record** : le meilleur pourcentage de chaque course reste dans le navigateur. Il remplit la case de la course dans le menu, et un drapeau le marque
  sur la piste.

**Changer une règle** : modifier `gameplay.ts` et `RaceReplay.cs` ensemble, puis lancer `npm run courses:write` et `npm run races:write`. Les deux langages
rejouent `tests/shared/races.json`, et un écart fait échouer les tests.

**Changer ou ajouter une course** : écrire sa chanson dans `songs.ts` et sa partition dans `scores.ts`, sous le même identifiant. Les signes sont expliqués
dans `tools/courses/score.ts`. Lancer ensuite `npm run courses:write`, qui écrit `App_Data/levels/immersive/`, puis `npm run races:write`. L’outil refuse
une course que sa propre partie ne finit pas, et dit à quelle mesure.

## Echo

La page `/echo` (`Components/Pages/EchoPage.razor`) présente le jeu et mène à sa [page itch.io](https://jeremy4gaming.itch.io/echo), où il se télécharge.
Ses images (`wwwroot/img/echo/`) viennent du jeu.

- **La page itch.io fait foi** : le dépôt d’Echo l’écrit dans `Tools/Publication/page.html`. Quand elle change, relire Echo, l’accueil, Projets et À propos.
- Ni numéro de version ni nombre de tests sur le site : ils changent plus vite que lui.
- Le film de l’accueil montre une image fixe d’Echo. Le jour où le jeu bouge moins, une vidéo peut la remplacer (`Home.razor`).
