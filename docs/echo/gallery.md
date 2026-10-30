# Galerie jouable — hub, niveaux et validation

Date : 2 octobre 2026. Cette étape remplace la sélection par cartes par un **hub jouable**. Les maquettes restent consultables séparément. La [parité de gameplay](legends-parity.md) détaille les mécaniques ajoutées ensuite (parois, frappe chargée, boss, courses rythmées…).

## Accès

- `/echo` : la galerie jouable, l’entrée par défaut.
- `/echo?level=jardins` (ou `marees`, `orage`, `infini`, `histoire`, `cadence-aube`, `cadence-cuivre`, `cadence-verre`) : accès direct à un parcours, utile pour les tests. Avec `&debug&x=146`, le parcours démarre près de cette position.
- `/echo/maquettes` : le carnet des sept maquettes, inchangé.
- `/echo/game.html` : la même galerie sans Blazor, depuis le `wwwroot` Client servi en statique.
- `/journey` : Horizons, inchangé.

## Ce qui est jouable

**Hub.** Une galerie sylvestre en 2,5D avec trois tableaux encadrés et peints localement, un par long parcours (étoiles gravées sous chaque cadre : arrivée, souvenirs, sans-faute). On s’y déplace librement. Le tableau proche est annoncé, et **sauter dans la peinture** lance son niveau. Passer dessous en marchant ne fait rien. En revenant, on réapparaît devant le tableau choisi.

**Moteur.** Simulation déterministe à pas fixe de 120 Hz, sans DOM ni Three.js (`game/Simulation.js`) :

- marche et course, saut à hauteur variable ;
- buffer de saut de 120 ms et coyote time de 100 ms, à valeur d’hypothèses à régler ;
- plané en maintenant le saut, glissade et rebond contre les murs, attaque plongeante ;
- frappe orientée qui touche une seule fois, **frappe chargée** en maintenant (portée accrue, sans déplacement) ; plongeon offensif avec **onde de choc** ;
- **course sur les parois marquées**, enjambement du sommet, budget rechargé au sol ;
- **arrêt sur impact** bref (jamais dans les niveaux rythmés) ;
- ressorts, courants d'air qui portent le plané, planches friables ;
- ennemis : Ronceur (dont le **fonceur** qui gratte puis charge), **Carapace** blindée, **Tireur** à télégraphe, **Luciole** volante (dont les **hanteuses** qui vous suivent), **feux follets** à attraper, **cages** de ronces à libérer, **arènes verrouillées** par des gardiens, **lettres SILE**, et un **boss** ;
- plongeon sur ressort = **méga-rebond**, zones **verglacées** à faible adhérence, pont de fuite à usage unique, **cœurs** (+1 PV), **canon** à angle, **lettres SILE**, **jets de forge** rythmés ;
- collisions avec murs, plafonds et plateformes traversables par le dessous ;
- plateforme mobile, points de vie, invulnérabilité temporaire, jalons et réapparition ;
- éclats, souvenirs, combo et score réellement calculés.

Il n’y a **ni dash ni élan**.

**Niveaux.**

| Niveau | Contenu |
| --- | --- |
| Les jardins suspendus (~480 m, plusieurs minutes) | Cinq actes en crescendo : **Fougères** (collines douces, premier saut de 2,5 m, ressort, pont qui chante sur un vide de 5,5 m, courant d’air), **Canopée & vallée** (feuilles qui tombent, cuvette avec ressort, hall de jets de sève), **Fourré profond** (vides de 2 à 5 m, Carapaces, grimpée facultative, grille à deux gardiens), **Poursuite** (la ronce court derrière vous : pente, vides, paroi à escalader, toboggan), **Canyon & arche** (deux canons en chaîne, route en fourche, planches du ciel, tunnel bas au coup lourd, grand vide de 8 m à planer, Gardien). Le sol roule en petites marches (≤ 0,35 m, franchies en courant) sur des plateaux de 3 à 11 m ; les vides varient de 2 à 8 m ; des traînées de Lums épousent le relief et dessinent les sauts. Cinq Carapaces, deux Tireurs, deux Lucioles, un fonceur, sept cages, un cœur, lettres SILE (le E sur les deux voies), 11 jalons, 3 souvenirs |
| La fabrique des marées (~365 m, plusieurs minutes) | La **route suit la houle** (plateaux, jamais de plat), deux ponts de **planches friables** (le second sous le feu d’un Tireur), **canon du ressac** par-dessus le récif, trois Tireurs, quatre Carapaces, tuyau bas au **coup lourd** sur sol plat, grande houle à planer, **fuite** sur pont à usage unique, un **fonceur**, deux **cages**, un **cœur**, verglas, plateformes mobiles, 9 jalons, 3 souvenirs |
| La constellation d’orage (~340 m, plusieurs minutes) | La **route grimpe** (plateaux, **deux parois à escalader** dont une récompensée d’un **cœur**), **chute verglacée** vers le gouffre à planer, tunnel de verre au **coup lourd** et **arène du Gardien** sur sols plats, un Tireur, cinq Lucioles, voie de verre haute, **balcons**, un **fonceur**, une **cage**, un **cœur**, verglas, et l’arène du **Gardien-racine** qui ferme l’arche, 7 jalons, 3 souvenirs |

La dérive infinie, le dernier phare et les trois cadences rythmées restent jouables par adresse directe
(`?level=infini`, `histoire`, `cadence-aube/cuivre/verre`), hors de la galerie.

Chaque parcours se termine sous une arche et affiche un **bilan réel** : score, éclats, souvenirs, temps et retours au jalon (et, en course rythmée, le pourcentage d’actions **sur le temps**). La pause gèle la simulation et la musique.

**Courses rythmées.** Le joueur court seul au tempo ; il saute, plane et frappe. Un obstacle est placé là où l’action tombe naturellement sur le temps, et aucun appui hors tempo n’est refusé : être sur le temps rapporte seulement des points. La musique est l’horloge maîtresse ; le métronome visuel reste affiché sans son ; une chute ramène à une frontière de phrase, musique comprise.

**Commandes.** ZQSD, Espace pour sauter ou planer, F ou clic gauche pour frapper (**maintenir pour charger**, relâcher pour le coup lourd), Maj pour courir (contre une paroi marquée : escalade), S pour plonger, Échap pour la pause. Les touches sont remappables avec détection des conflits. Sur mobile : joystick virtuel, que l’on incline à fond pour courir, ainsi que les boutons Saut et Frappe en multitouch. Les manettes standard sont prises en charge, mais n’ont pas été testées sur du matériel réel.

## Direction visuelle

Les captures et vidéos de gameplay de Rayman Legends ont servi de référence pour la densité des décors, la profondeur peinte, la lisibilité du plan de jeu et les silhouettes contrastées (voir [video-study.md](video-study.md)). Tout est **dessiné localement** au canvas et en géométrie Three.js : arbres et canopées, lianes, terre stratifiée et frangée de mousse, aqueducs et roues de cuivre, cristaux et étoiles, cadres dorés, plans d’avant-scène qui défilent plus vite que le sol. Sile, les Ronceurs, Carapaces, Tireurs, Lucioles et le Gardien-racine sont originaux. Le personnage s’étire, s’écrase et se penche ; poussière, éclats et traînées de paroi réagissent aux actions. Aucun sprite, texture, niveau ou son de Rayman n’est utilisé.

## Validation

| Contrôle | Résultat |
| --- | --- |
| Build Release | Succès, 0 avertissement |
| Tests .NET | **77 réussis** : routes, ressources et galerie autonome |
| `npm run test:echo` | **134 réussis** (moteur, ennemis, niveaux, partitions, synchronisation, bande-son, effets, modèles, décors) |
| `npm run test:journey` | **437 réussis** (Horizons) |
| `npm run test:stack`, lint | Succès |
| `tests/echo/echo-game.browser.js` | Réussi en statique **et** dans Blazor |
| Essais navigateur ponctuels | Escalade, frappe chargée, onde de choc, boss avec sa barre de vie, course rythmée jouée au clavier, musique active : dérive ≈ 20 ms |

Les tests du moteur vérifient notamment :

- l’entrée dans un tableau uniquement en sautant, et le retour devant ce tableau ;
- les trois longs parcours, terminés sans mort par un joueur automatique qui court, saute, frappe et **charge** (Jardins ~78 s, Marées ~58 s, Orage ~62 s avec boss) ;
- les tracés distincts, avec voies hautes et ennemis posés au sol ;
- le buffer, le coyote time et le saut variable ;
- le plané, le plongeon et l’absence de dash ;
- une frappe unique sans exploitation possible, les dégâts, la réapparition et les chutes ;
- l’escalade, la charge, l’onde de choc, le gel d’impact, chaque ennemi, le boss et sa porte, les ressorts, courants d’air et planches ;
- trois partitions équitables, jouées sur le temps, en avance et en retard par un joueur automatique ;
- le mode infini sur plus de 450 unités, avec une mémoire bornée.

Le test navigateur couvre :

- la marche ZQSD et l’annonce du tableau, puis l’entrée par un saut ;
- la frappe d’un Ronceur, le saut, le score réel, le gel en pause et le retour au hub ;
- le remappage ;
- en **390 × 844**, l’entrée dans un tableau avec de vrais événements multitouch (joystick et saut) ;
- en **844 × 390**, la disposition paysage ;
- l’absence de débordement, un seul canvas, aucune requête vers l’ancien jeu et aucune erreur.

Pour la régression, Horizons a démarré, sauté (charge puis relâchement) et s’est mis en pause. Le retour vers la galerie détruit bien le diagnostic d’Horizons. La route `/echo/maquettes` affiche toujours ses sept planches.

Défauts corrigés pendant la vérification :

- une touche déjà maintenue au moment de la prise de focus était ignorée ;
- les commandes tactiles n’apparaissaient pas en paysage sur un téléphone non détecté comme tactile ;
- la réapparition du mode infini renvoyait vers un terrain déjà libéré ;
- une racine décorative masquait la lecture du parcours ;
- un message de jalon apparaissait dès le départ.

## Limites honnêtes

- La musique est une bande-son originale synthétisée (instruments, compositions par thème, intensité adaptative). Le calage a été mesuré (dérive), pas écouté sur du matériel varié.
- La progression est sauvegardée dans le navigateur (meilleurs score, temps et souvenirs par parcours, 3 étoiles par tableau : arrivée, souvenirs, sans-faute). Rien n’est verrouillé. Il n’y a ni eau, ni cordes, ni mode à plusieurs.
- L’animation reste celle d’un sprite dessiné par du code, pas d’un squelette animé ; les décors sont générés, pas peints à la main.
- Il n’y a pas eu de test sur téléphone physique ni sur manette réelle. Les performances ont été observées sur un ordinateur : environ 250 à 300 draw calls et 200 000 à 1 500 000 triangles par scène (modèles 3D + post-traitement), sans mesure en i/s sur mobile.
- Version du 2 octobre déployée sur Azure (galerie à huit tableaux à l’époque) ; aucun commit ou push Git.
