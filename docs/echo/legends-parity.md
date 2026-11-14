# Parité de gameplay avec Rayman Legends

Date : 2 octobre 2026. Cette page dit ce qui est reproduit de **l'esprit de jeu** de Rayman Legends dans Échos, où se trouve chaque élément dans le code, comment il est vérifié, et ce qui ne l'est pas.

## Principe

- **Reproduit** : les mécaniques et leur sensation (course sur les murs, frappe chargée, plongeon, plané, niveaux écrits comme une partition, ennemis à télégraphe, boss à motifs…). Une mécanique de jeu n'est pas une œuvre protégée.
- **Recréé en original** : tous les assets. Personnage, ennemis, décors, niveaux, sons et musiques sont dessinés ou synthétisés localement par du code. Aucun sprite, texture, modèle, tracé de niveau ni piste d'Ubisoft n'est utilisé, copié, redessiné à l'identique ou « inspiré image par image ».
- **Pourquoi cette limite** : refaire à l'identique les personnages, décors, niveaux ou musiques d'un jeu commercial est de la contrefaçon, même redessiné de zéro ; le jeu est publié sur Azure. La frontière était déjà posée dans [references.md](references.md) et reste inchangée.
- **« À la perfection »** : ce n'est pas démontrable ici. Aucune constante de Rayman n'a été mesurée (voir *Limites*). Ce qui est vérifié, c'est que chaque mécanique tient ses propres promesses, par des tests.

## Mécaniques

| Mécanique | Dans Échos | Code | Vérification |
| --- | --- | --- | --- |
| Course sur les murs | Courir ou sauter contre une paroi **marquée** (repères lumineux) l'escalade à vitesse constante, enjambe le sommet, budget de 1,25 s rechargé au sol, saut mural possible | `Simulation.js` (`wallRun`) | Tests dédiés ; la paroi de l'Orage est un vrai verrou (marcher seul ne passe pas) |
| Frappe rapide / chargée | Appui = coup rapide ; maintenir après = charge, relâcher = coup lourd à portée accrue, **sans déplacement** (pas de dash) ; interrompue par un dégât | `Simulation.js` (`MOVES`) | Tests dédiés (portée, annulation, dégâts) |
| Plongeon et onde de choc | Plongeon en l'air ; à l'atterrissage une onde abat les ennemis proches au sol et étourdit les blindés ; **plonger sur un ressort donne un méga-rebond (×1,7)** | `shockwave()` | Tests dédiés (portée, blindés étourdis, méga-rebond) |
| Cages à libérer | Cages de ronces inoffensives au toucher, à frapper (+450, carillon, annonce) | `FOES.cage` + art local | Tests dédiés (toucher, frappe, bonus) |
| Ennemi fonceur | Même espèce que le Ronceur : gratte le sol (télégraphe + badge), **fonce**, se repose ; on le saute pendant le télégraphe | `CHARGER`, `thinkFoe` | Tests dédiés (télégraphe, charge, repos, esquive) |
| Fuite sur sol qui s'effondre | Planches à usage unique qui ne repoussent pas ; le jalon les restaure après une chute, jamais de blocage | `crumble` sans `regrow` + `respawn()` | Tests dédiés (rupture, restauration, retraversée) |
| Verglas | Zones à adhérence ÷4 (même vitesse de pointe et mêmes sauts), annoncées par texte | plateforme `slick` | Tests dédiés (accélération, traversée) |
| Cœurs | +1 PV (max 3), placés à mi-niveau des longs parcours | pickups `heart` | Tests dédiés (soin, plafond) |
| Roseaux-canons (Donkey Kong) | Ressorts directionnels à angle vers un perchoir à cache ; trajectoire prouvée par test | `spring.angle` | Tests dédiés (atterrissage) |
| Lettres SILE (Donkey Kong) | 4 lettres par niveau sur la route (+150), HUD et bilan, meilleur set sauvegardé | pickups `letter` | Tests dédiés (collecte par le robot, records) |
| Jets de forge rythmés (Donkey Kong) | Ne brûlent que pendant leur cycle, veilleuse d'avertissement ; on les saute comme des épines | `hazard.jet` + art local | Tests dédiés (cycle, phase, traversée) |
| Feux follets | Collectibles qui fuient et se rattrapent (+150) ; les cages ouvertes en libèrent 3 à attraper vite | `FOES.wisp` + art local | Tests dédiés (fuite, capture, expiry) |
| Lucioles hanteuses | Dérivent lentement vers le joueur sans quitter leur zone ; on les distance ou on les frappe | `haunt` dans `thinkFoe` | Tests dédiés (poursuite, laisse) |
| Arènes verrouillées | Un mur de ronces infranchissable (trop haut pour sauter) s'ouvre quand ses deux gardiens tombent ; reste ouvert après une chute | `level.gates` + `respawn()` | Tests dédiés (blocage, ouverture, persistance) |
| Coupes transformées en étoiles | 3 étoiles par tableau (arrivée, souvenirs, sans-faute), meilleurs résultats sauvegardés dans le navigateur, rien de verrouillé | `game/Progress.js` | Tests dédiés (records, corruption, affichage) |
| Arrêt sur impact | Gel de 35 à 120 ms à chaque coup, qui garde les appuis ; **désactivé** dans les niveaux rythmés | `stopTime()` | Tests dédiés (gel borné, appui conservé) |
| Plané dirigeable | Maintenir le saut en tombant ; dans un courant d'air, il porte vers le haut | `updrafts` | Tests dédiés + route facultative atteinte |
| Ressorts | Fleur-ressort qui lance plus haut qu'un saut, plus haut encore avec le saut maintenu | `springs` | Tests dédiés + route facultative atteinte |
| Plateformes friables | Planches qui cèdent peu après le pas, repoussent ensuite, laissent passer qui court | `crumble` | Tests dédiés (rupture, passage rapide, repousse) |
| Ennemis variés | Ronceur, **Carapace** (blindée), **Tireur** (télégraphe puis graine), **Luciole** (vole), tous distincts à la silhouette | `Foes.js` | Tests dédiés par type d'ennemi |
| Projectiles | Graines que l'on peut **frapper**, ondes basses et solides que l'on **saute** | `updateShots()` | Tests dédiés (frapper la graine, sauter l'onde) |
| Boss | Gardien-racine : marche, lève les bras (avertissement), frappe le sol (deux ondes), vacille ; vulnérable **uniquement** étourdi ; 5 points de vie ; arène fermée ; recommence au complet après une défaite | `thinkBoss()` | Tests dédiés ; vaincu par un robot dans le niveau |
| Niveaux musicaux | Défilement au tempo, obstacles écrits en partition (un jeton par temps), difficulté qui ne refuse jamais un appui hors tempo | `Score.js` | validation d'équité, robots à l'heure / en avance / en retard |
| Musique maîtresse | L'horloge audio pilote la simulation : petite dérive absorbée, grande dérive recale la musique ; retour de la musique au jalon en cas de chute | `Sync.js`, `MusicPreview.js` | tests purs, et mesure réelle dans Chrome (≈ 20 ms) |
| Effets en rythme | Les actions jouent une note pentatonique de l'accord en cours, calée sur la croche proche | `effect(…, { melodic })` | test avec contexte audio simulé |
| Retour visuel | Particules, secousse de caméra, étirement et écrasement du personnage, plans d'avant-scène, métronome | `Particles.js`, `WorldView.js` | tests des particules ; captures |

## Niveaux

| Niveau | Contenu | Vérifié par |
| --- | --- | --- |
| Jardins suspendus (620 m ; version 6 en travail : `?level=jardins6`, 620 m, pentes, lianes, salles secrètes) | Deux ressorts et courants d'air, deux parois à escalader, tunnel bas au coup lourd, grand vide à planer, cinq Carapaces, deux Tireurs, deux Lucioles | robot : fini, 0 mort en ~78 s ; routes facultatives atteintes |
| Marées (620 m) | Deux ponts friables (le second sous le feu), trois Tireurs, quatre Carapaces, tuyau bas au coup lourd, grande houle à planer | robot : fini, 0 mort en ~58 s |
| Orage (650 m) | Deux parois à escalader, tunnel de verre au coup lourd, gouffre à planer, un Tireur, cinq Lucioles, voie de verre, Gardien-racine | robot (escalades + boss) : fini, 0 mort en ~62 s ; marcher seul ne passe pas la première paroi |
| Dérive infinie | Ennemis variés à partir du deuxième palier | 60 graines × 24 segments : jamais d'ennemi hors plateforme |
| Cadences d'aube, de cuivre, de verre | 96 / 112 / 128 BPM, 84 à 93 s | robot sur le temps, en avance de 120 ms, en retard de 70 ms : tous finissent sans mort |

## Limites

- **Rien n'est mesuré sur Rayman Legends.** Saut, gravité, coyote time, temps de charge, vitesses : ce sont **nos** hypothèses. Aucune n'est présentée comme une valeur du jeu d'Ubisoft, et le jeu n'a pas été exécuté pour les relever.
- **Moteur prêt, pas encore dans les trois niveaux** (voir [plan-plateforme.md](plan-plateforme.md)) : pentes, glissade, accroche de rebord, lianes, eau et marée, vent, plateformes commandées, salles secrètes, six ennemis de plus, boss en scripts. Seul `?level=jardins6` les utilise.
- **Absent** : bascules, trophées, niveaux d'invasion, mode à plusieurs, Murfy. La progression (étoiles, cages libérées, coupe d'éclats) est sauvegardée ; les règles de déblocage existent mais la galerie ne verrouille encore rien.
- **Art** : décors et textures sont générés par script (Blender et canvas). C'est cohérent et lisible, mais ce n'est pas de la peinture à la main, et les personnages sont des modèles 3D faits avec Blender et animés par clips (course, saut, frappe, plané, course murale, etc.) ; il manque encore les clips de glissade, d'accroche, de liane et de nage.
- **Musique** : synthèse Web Audio de motifs courts. Elle suit le tempo et sert d'horloge, mais ce n'est pas une partition composée et mixée. Le ressenti du calage n'a été mesuré que par la dérive (≈ 20 ms), pas écouté sur du matériel varié.
- **Matériel** : essais sur ordinateur (Chrome). Pas de téléphone ni de manette physiques. Le test du jeu en portrait et en paysage reste émulé.
- Les « parfaits » des courses rythmées comptent les appuis à ±70 ms d'un temps ; ce seuil est un réglage à ajuster en jeu.

## Aide au développement

`/echo?level=orage&debug&x=146` démarre un parcours près d'une position donnée (utile pour essayer le boss). Le paramètre n'a d'effet qu'avec `debug` dans l'adresse.
