# Échos — carnet des maquettes

**Nom de travail : Journey · Échos.** Un jeu de plateforme musical 2,5D : le volume vient de Three.js, la trajectoire reste sur un plan lisible. Sile, petit messager-graine portant une lanterne de céramique, réveille les instruments d'îles silencieuses. C'est une expérience nouvelle, pas une transformation du jeu de glisse Horizons.

## Consulter les supports

- Dans l'application : `/journey-next` ou `/journey-next/maquettes`.
- Sans Blazor : `/journey-next/index.html` depuis un serveur statique dont la racine est le `wwwroot` Client.
- Les sept planches partagent une vraie prévisualisation Three.js : sculpture 3D organique, textures peintes générées localement, décor illustré en trois plans, lumière et personnage articulé. Une illustration SVG originale permet aussi la consultation sans WebGL.
- Le menu change de parcours ; ZQSD et le joystick testent la locomotion sur la plateforme de présentation ; les gestes testent les poses et les réactions des Ronceurs. Musique, réglages, remappage, formats mobiles, chapitres et états pause/bilan sont interactifs.
- Le bouton **Immersion** permet d'évaluer la scène à la taille du viewport, sans le chrome de l'atelier. Sur mobile, cet aperçu suit automatiquement la rotation de l'écran. Le bouton « Maquettes » en sort sans recharger la page.
- Chaque planche peut être ouverte par un lien contenant `?maquette=…`. Les scores, durées et collectibles du HUD sont **des données de démonstration**, pas une progression gagnée.

## Sept planches

| Planche | Validation visuelle / interactions | Encore absent à ce stade |
| --- | --- | --- |
| **01 · Menu principal** | Grand mot-symbole, monde vivant, navigation vers cinq expériences, choix de niveau, accès aux réglages. | Déblocage, sauvegarde de campagne, véritable lancement de partie. |
| **02 · Gameplay desktop** | Scène latérale, HUD, éclats en arc, détour haut ; ZQSD, course, saut/plané, frappe **F ou clic gauche**, rebond au mur et plongeon prévisualisés. Les Ronceurs ont une réaction à la frappe. | Physique, collisions de plateforme, IA/dégâts, score calculé et parcours complet. La locomotion libre de l'aperçu reste confinée à sa plateforme. |
| **03 · Gameplay mobile** | Portrait **et** paysage, **joystick virtuel**, boutons Saut/Frappe ≥ 56 px, multitouch, maintien pour planer, pleine inclinaison pour courir, annulation propre. | Tests de ressenti sur appareils physiques, collisions/contacts muraux du vrai moteur et calibration. |
| **04 · Niveau musical** | Trois palettes/parcours sélectionnables, frise en beats, plateformes-résonateurs, obstacles corail et éclats ambrés ; son original optionnel synchronisé à l'aperçu. | Trois niveaux intégralement jouables, calibration de latence et mixage final. |
| **05 · Niveau infini** | Plans déterministes de segments, graine modifiable, difficulté début/intermédiaire/expert, score/combo illustrés, alternance défi/repos. | Streaming en course, garanties d'atteignabilité physiques, anti-farming, session longue. |
| **06 · Niveau histoire** | Trois scènes : silence → rencontre → réveil ; évolution lumière/porte, sous-titres et transitions réversibles. | Campagne exploratoire, collisions, triggers sauvegardés et checkpoints. |
| **07 · Pause & bilan** | Deux états réels d'interface, reprendre/revoir la scène, régler, retour au menu, réessai, parcours suivant ; bilan lisible. | Résultat réel d'une partie, médailles calculées, progression persistante. |

## Direction artistique modulable

| Rôle | Palette de référence | Intention |
| --- | --- | --- |
| Ombres / socles | `#204b46` | Basalte profond et séparation du plan jouable. |
| Mousse / surfaces | `#9bc969` | Délimitations lisibles, végétal affirmé. |
| Ciel / brume | `#215367` / `#b8d6a4` | Profondeur forestière et lumière jade. |
| Papier / texte | `#fff3cc` | Typographie claire sur plaques sombres. |
| Rythme / récompense | `#ffd678` | Ambre, lumière de la lanterne et éclats. |
| Danger | `#e77462` | Corail oxydé **et forme anguleuse**, jamais couleur seule. |

Variantes : atelier des marées (terre cuite, turquoise, cuivre) ; constellation d'orage (prune, sauge froide, or pâle). Les valeurs sont regroupées dans `Catalog.js`, non dispersées dans le contrôleur. Le rendu n'utilise aucun modèle/texture externe. Les mélodies de l'aperçu sont composées dans le catalogue et synthétisées par Web Audio, pas extraites d'un jeu.

### Silhouette et animation

Sile possède des jambes et bras **reliés**, un corps-grain couvert de céramique, une capuche-feuille asymétrique, des yeux expressifs et une lanterne ventrale. Le menu le présente plus grand que la scène de jeu. L'aperçu montre course, anticipation, frappe, sauts, voile de feuilles pour planer, rebond et réception. La frappe peut se superposer au saut sans le couper. Ces poses ne prouvent pas encore la qualité d'une physique de plateforme.

Les **Ronceurs** sont des coques végétales corail/ardoise, avec petites jambes et couronne de ronces. Ils réagissent à une frappe à portée dans l'aperçu. Ce comportement graphique n'est pas présenté comme une IA de combat terminée.

### Commandes retenues après les corrections utilisateur

**Pas de charge de saut, pas d'action « élan », pas de dash.** Le vocabulaire d'actions reprend celui étudié dans Legends, avec une représentation originale.

- Desktop par défaut : ZQSD ; Espace pour sauter et maintenir le plané ; **F ou clic gauche dans la scène pour frapper** ; Maj pour courir ; S en l'air pour prévisualiser le plongeon.
- Paramètres : toutes les touches peuvent être réaffectées ; conflit signalé sans écraser une autre action ; préréglages ZQSD/WASD/flèches ; option clic gauche ; sauvegarde Next isolée. Les lettres sont interprétées par `KeyboardEvent.key`, y compris sur AZERTY.
- Mobile : joystick de **88 à 112 px** selon la largeur, boutons Saut/Frappe séparés, maintien du saut pour planer, pleine inclinaison pour courir, bas en l'air pour plonger. Pointer capture, multitouch et `pointercancel` sont gérés.
- Manette standard : stick/D-pad, A saut maintenu, X frappe, gâchette droite/RB course, Start pause. Prévisualisation implémentée ; vérification sur manette physique restante.
- Le rebond au mur est une démonstration explicite tant que les contacts du moteur ne sont pas implémentés. Aucun double saut libre n'est annoncé comme un mécanisme livré.

### Lisibilité et ergonomie

- Arrière-plan moins contrasté ; décor au-dessus/derrière le plan de marche ; sommet des plateformes continu et identifiable.
- Récompenses = losanges, dangers = pointes corail, surface = mousse claire. Les légendes restent visibles sans son.
- Desktop : joueur au tiers gauche, place pour lire la prochaine réception, indications courtes hors trajectoire.
- Mobile portrait : cadrage resserré mais horizon d'anticipation préservé ; contrôles dans une bande réservée, jamais sur les plateformes décisives.
- Mobile paysage : boutons espacés à gauche/droite et marges tenant compte des safe areas.
- Les réglages de contraste/mouvement sont appliqués immédiatement, sans recharger l'ancien jeu.
- Police de corps existante, titre original en sérif ; navigation et dialogues utilisables au clavier avec focus visible.

## Les cinq expériences prévues

| ID | Nom | Caractère musical / rythme cible | Motif de gameplay à développer |
| --- | --- | --- | --- |
| `jardins` | Les jardins suspendus | **96 BPM**, notes pincées, douceur d'aube | Niveau de référence : course/frappe, saut simple, arcs d'éclats, plané et détour optionnel. |
| `marees` | La fabrique des marées | **112 BPM**, maillets et pulsation de cuivre | Plateformes résonantes, alternance haut/bas, portes annoncées une phrase avant. |
| `orage` | La constellation d'orage | **128 BPM**, verre et arpèges | Sauts/frappes alternés, rebonds et plongeons, finale sans surcharge. |
| `infini` | La dérive infinie | Boucles adaptatives originales | Segments bornés et atteignables ; difficulté progressive avec repos. |
| `histoire` | Le dernier phare | Ambiance à motifs, pas de tempo imposé | Exploration, rencontre visuelle, réveil du phare, trois graines-souvenirs. |

Toutes les durées annoncées dans l'atelier sont des **intentions de niveau**. L'aperçu sonore est une esquisse synthétique, pas une bande-son finalisée.

## Décisions provisoires, pas de blocage de validation

- Identité Échos, palette végétal/minéral, plan de jeu XY et personnage Sile retenus comme hypothèses réversibles.
- Les interfaces de catalogue/horloge/renderer sont séparées pour pouvoir changer couleurs, proportion, BPM et présentation sans changer la future physique.
- Le premier niveau devra passer les critères de [roadmap.md](roadmap.md) avant duplication en trois parcours musicaux.
- Le développement peut continuer après consultation des maquettes, sans attendre une autorisation manuelle ; il ne doit pas appeler « jeu fini » cette phase de direction.

## Révision visuelle après retour utilisateur

La première proposition, trop contemplative et géométrique, a été révisée à partir de **vraies captures et images de gameplay** de Legends : courbes de racines, végétation illustrée, volumes moussus, profondeur en plusieurs plans, textures brossées, personnage plus expressif et présence d'ennemis. Marées possède des roues de cuivre / surfaces aquatiques ; Orage des cristaux et constellations, pas seulement un changement de couleur de la forêt. L'[étude vidéo](video-study.md) distingue ce qui a réellement été observé de ce qui reste à mesurer.
