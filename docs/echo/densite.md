# Echo v2 — Densité, variété et envie d'explorer (règles et plan)

Date : 21 novembre 2026. Retour du joueur : « Les deux niveaux font **très vides**, pas assez de **variété**. Regarde
comment font Mario Odyssey et Astro Bot pour rendre le jeu agréable à découvrir et qui donne envie aux joueurs. »
Ce document : ce que font ces jeux (sources), la mesure de la densité actuelle, des **règles mesurables**, le plan par
niveau et par quartier, les jouets à créer et la checklist de validation. **Tout reste original** : on reprend des
principes, jamais des noms, personnages, objets, sons ou visuels.

Outil de mesure : `node tools/echo2_density.ts royaume|foret [--json]` (sans rendu, < 1 s). Tests :
`tests/echo2/density.test.ts` (garde-fous tenus + cibles en `todo` qui ne font pas échouer la suite).

---

## 1. Ce que font les références (évidence → inférence)

### Référence 1 — Super Mario Odyssey (Nintendo, 2017)
- **Évidence** : le réalisateur Kenta Motokura décrit des « espaces bac à sable avec une **haute densité d'éléments de
  jeu dans un espace relativement petit** », conçus « pour inciter à regarder à certains endroits » ; « vous voudrez
  regarder derrière chaque mur suspect, sauter sur chaque falaise » ; « presque tout ce qui attire l'œil du joueur peut
  le récompenser » ([Game Informer, 2017](https://gameinformer.com/b/news/archive/2017/06/17/marios-developers-on-hat-capture-and-peachs-love-for-mario) ;
  [Kotaku, 2017](https://kotaku.com/i-played-30-minutes-of-super-mario-odyssey-and-it-sure-1796037732) ;
  [Polygon, E3 2017](https://polygon.com/e3/2017/6/13/15786474/super-mario-odyssey-hat-nintendo-switch-interview-e3-2017) ;
  [TIME](https://time.com/4997917/super-mario-odyssey-nintendo-switch)). La critique parle de l'épisode « le plus dense »
  ([Ars Technica](https://arstechnica.com/gaming/2017/10/super-mario-odyssey-review-marios-densest-deepest-adventure-yet)).
- **Évidence (analyse critique)** : le royaume urbain est jugé le meilleur parce que « **plus petit mais plus dense** »,
  vertical, avec une **dizaine de natures de défis différentes** (jouet télécommandé, corde à sauter, musiciens à
  retrouver, lettres à épeler, égouts, salles à part…), alors qu'un royaume plus linéaire n'en a que 4 ; les longues
  étendues de course sont le reproche principal ([Josh Bycer, Game Developer, 2018](https://www.gamedeveloper.com/design/the-level-design-of-super-mario-odyssey-s-best-stage)).
- **Inférence (jeu observé, ordres de grandeur)** : 40 à 90 lunes par royaume (Chutes ~40, Lac ~42, Bois ~76, Métro
  ~81, Sable ~89, compte public des guides) ; un royaume se traverse en 30 à 75 s de course ; pièces, pièces
  régionales (50 à 100 par royaume), ennemis à capturer, PNJ, drapeaux et « choses bizarres » visibles toutes les 2-3 s.
  Le royaume est un **anneau de petits sites** de 20-40 m reliés par des raccourcis, chacun avec son idée.

### Référence 2 — Astro Bot (Team Asobi, 2024)
- **Évidence** : GDC 2025, « The Making of Astro Bot » (Nicolas Doucet) : les niveaux sont **choisis et construits autour
  d'une mécanique**, chacun doit avoir un jeu unique et ne jamais ressembler à un autre
  ([IGN](https://ign.com/articles/astro-bot-cut-content-included-a-bird-flight-level-and-a-headless-astro) ;
  [gagadget](https://gagadget.com/en/621982-behind-the-scenes-of-astro-bot-team-asobi-studio-director-tells-about-the-teams-approach-to-creating-the-best-game-of-2024)) ;
  « qualité plutôt que quantité », jeu volontairement court, **actif 98,3 % du temps** (12 min 30 de cinématiques en
  tout), « une nouvelle mécanique tout le temps », simplifier chaque pouvoir
  ([Game Developer, 2025](https://gamedeveloper.com/design/-it-s-okay-to-make-a-small-game-astro-bot-director-nicolas-doucet-says-tiny-ideas-contain-huge-potential)) ;
  **tempo** tenu par le placement des ennemis, plateformes et robots à sauver ([The Verge, 2025](https://theverge.com/games/689596/astro-bot-director-playstation-icon-gdc-2025) ;
  [Geek Culture](https://geekculture.co/astro-bot-director-says-smaller-scale-and-aa-nature-was-key-to-games-success)).
- **Évidence (critique)** : « **tout réagit au toucher** : les arbres se balancent et perdent leurs feuilles, la neige et
  le sable se creusent » ([Rolling Stone, 2024](https://rollingstone.com/culture/rs-gaming/playstation-astro-bot-review-beats-mario-1235094764)).
- **Inférence** : ~80 niveaux de 5 à 15 min, ~300 robots à sauver : une découverte « majeure » toutes les 1 à 2 min, une
  micro-réaction (pièce, objet frappé, PNJ qui réagit) toutes les 1 à 3 s.

### Référence 3 — principe « introduire, développer, retourner, conclure »
- **Évidence** : Koichi Hayashida (Nintendo) décrit la structure en quatre temps d'un niveau autour d'**une idée** :
  la présenter sans danger, la développer, la retourner (surprise), la conclure
  ([Gamasutra / Game Developer, 2012](https://www.gamedeveloper.com/design/the-structure-of-fun-learning-from-i-super-mario-3d-land-i-s-director)).
- **Application** : chaque quartier et chaque site de 30-50 cases suit ces quatre temps.

### Principes transférables (originaux pour Echo v2)
1. **Densité locale, pas surface** : un monde paraît grand par ses repères et petit (dense) sous les pieds. Le royaume
   fait 80 s de traversée : la taille est juste, c'est le remplissage entre les sites qui manque.
2. **Boucle des 3 / 10 / 60 s** : une **micro-réaction** toutes les ~3 s (éclat, plante qui réagit, bestiole qui
   s'envole), une **interaction** toutes les ~10 s (cachette, jouet, mécanique, ennemi), une **découverte** toutes les
   ~60 s (Goutte, secret, habitant, panorama).
3. **Tout ce qui attire l'œil récompense** : silhouette étrange, lumière, son → toujours quelque chose (au minimum des
   éclats ; souvent une cachette ; parfois une Goutte).
4. **Une idée par site, puis ses variations** : une mécanique signature par quartier, déclinée 3 à 5 fois (seule,
   enchaînée, chronométrée, combinée, retournée).
5. **Le monde réagit** : herbe, buissons, eau, fleurs, bestioles, habitants répondent au passage, au saut, à la frappe.
6. **Repères en couches** : un monument lointain (où aller), un repère moyen par site (quoi faire ici), des appâts
   proches (éclats, lueurs) qui dessinent le chemin.
7. **Vie partout** : habitants et créatures ambiantes dans chaque quartier, avec des répliques courtes.
8. **Tension / repos** : alterner passages exigeants et clairières à jouets ; le repos est aussi plein (jouets), mais
   sans danger.
9. **Récompense lisible** : son, éclat, compteur, petite fanfare ; récompense de **niveau moyen** (collection régionale)
   entre l'éclat et la Goutte.

---

## 2. Mesures actuelles (base `7fe4360`)

Méthode (`tools/echo2_density.ts`) : une **interaction** = cachette (cosse, coque, buisson, cosse dorée), champignon,
fleur-rebond, colonne d'air, câble, courant, plateforme vivante ou rythmée, interrupteur, défi, course, habitant,
Ronceur, gardien, lanterne, Goutte / souvenir / objet de quête visibles. Les **éclats** sont comptés à part (guidage).
**Fils** : les rubans d'éclats du Gué vers chaque quartier (le chemin z = 0 pour la forêt), échantillonnés tous les
1 case ; interaction « sur le fil » à moins de 8 cases à plat. **Vide** : part du sol marchable hors eau à plus de
15 cases (≈ 2 s) de toute interaction. **Vues** : Gouttes, souvenirs, repères, défis, habitants visibles depuis
chaque lanterne (ligne de vue sur le relief seul, estimation haute). Course : 7,35 c/s.

### 2.1 Fils

| Fil | Long. | Éclats | Interactions | /100 cases | /min de course | Plus long vide | Part nue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Forêt** Clairière → Source | 198 | 50 | 54 | 27,3 | **120** | 8 c (1,1 s) | 4 % |
| Gué → Gorge | 284 | 47 | 9 | 3,2 | 14,0 | 90 c (12,2 s) | 70 % |
| Gué → Haut-Bois | 130 | 22 | 4 | 3,1 | 13,6 | 51 c (6,9 s) | 76 % |
| Gué → Lac | 91 | 12 | 2 | 2,2 | 9,7 | 75 c (10,2 s) | 86 % |
| Gué → Ruines | 254 | 43 | 2 | **0,8** | **3,5** | **163 c (22,2 s)** | 90 % |
| Gué → Prés | 154 | 26 | 2 | 1,3 | 5,7 | 142 c (19,3 s) | 92 % |
| Gué → Pic | 143 | 23 | 6 | 4,2 | 18,5 | 113 c (15,4 s) | 78 % |
| Gué → Grottes | 76 | 16 | 2 | 2,6 | 11,6 | 60 c (8,2 s) | 78 % |

Tronçons nus de plus de 30 cases (où poser en priorité) : Gorge (-27 ; 10) → (-71 ; -45) et (-129 ; -113) →
(-183 ; -181) ; Haut-Bois (0 ; -41) → (17 ; -86) et (21 ; -101) → (29 ; -149) ; Lac (53 ; 17) → (122 ; -2) ; Ruines
(48 ; 36) → (137 ; 162) et (148 ; 174) → (200 ; 214) ; Prés (-12 ; 44) → (-89 ; 161) ; Pic (-38 ; 28) → (-150 ; 30) ;
Grottes (1 ; 43) → (14 ; 92).

### 2.2 Quartiers

| Quartier | Aire (c²) | Interactions | /10 000 c² | Sortes hors génériques¹ | Vide | Habitants | Décor posé /10 000 c² |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Forêt** (bande de 225 × 60) | 13 440 | 58 | **43** | 9 | 34 % | 0 | **1 722** |
| Gué des Lanternes | 14 400 | 31 | 21,5 | 9 | 32 % | 3 | 6 |
| Gorge de la Cascade | 45 600 | 27 | 5,9 | 10 | **83 %** | 0 | 1 |
| Haut-Bois | 47 424 | 41 | 8,6 | 12 | 70 % | 1 | 2 |
| Lac Miroir | 52 304 | 49 (dont 29 nénuphars) | 9,4 | 8 | 75 % | 0 | 1 |
| Ruines de la Source | 41 760 | 30 | 7,2 | 10 | 66 % | 1 | 3 |
| Prés Venteux | 49 200 | 43 (dont 14 cosses) | 8,7 | 9 | 65 % | 1 | 3 |
| Pic des Vents | 39 600 | 30 | 7,6 | 7 | 68 % | 1 | 2 |
| Grottes Lumineuses | 11 232 | 16 | 14,2 | 5 | 67 % | 0 | 7 |

¹ Génériques exclus : Goutte, lanterne, objet de quête, cosse, buisson.

Mécaniques du monde ouvert, **dans tout le royaume** : 5 colonnes d'air, 2 tyroliennes, 0 liane, 3 fleurs-rebonds,
1 courant d'eau, 9 plateformes rythmées (6 dans les Ruines, 3 dans les Grottes), 4 plaques, 7 habitants, 18 Ronceurs.
Décor : **73 marqueurs pour 360 000 c²** (un seul arbre `tree`, 0 buisson de décor, 0 rocher, 0 bestiole), contre
~2 900 éléments posés par `Woodland.ts` dans la forêt (dont ~2 300 dans la bande de jeu de 13 440 c² : 1 722 / 10 000 c², sans compter l’herbe GPU).

### 2.3 Vues depuis les lanternes (points d'intérêt à < 60 / < 160 cases)

Gué 11/16 · Gué rive nord 10/25 · **pied de la gorge 0**/24 · fond de la gorge 8/10 · **Seuil 4/5** · **rampe du
Haut-Bois 0**/32 · pied de l'arbre 11/16 · village perché 12/20 · **rive du lac 1**/29 · île de l'Aiguille 5/11 ·
**entrée des Ruines 4**/14 · Sanctuaire 8/18 · cœur des Prés 10/23 · Girouette 11/19 · **départ de la route 2**/16 ·
Belvédère 7/11 · Sommet 8/13 · Grottes 7/8.

### 2.4 Ce que montre le jeu (Chrome, préréglage courant)

- **Royaume** : depuis le Gué, les Prés, la rive du lac ou le départ des Ruines, l'écran est une **pelouse nue** : herbe
  rase texturée, quelques éclats en file, une lanterne. Pas d'arbre, de buisson de décor, de fleur, de rocher, de
  bestiole ; falaises en blocs `cliff` nus ; les îles du lac sont des dômes lisses. Le décor « squelette » attend son
  habillage (`royaume-sources.md` § 6) : c'est **la première cause** de l'impression de vide.
- **Forêt** : visuellement dense (sous-bois, fleurs, champignons, cosses sur le chemin, cascade en fond) et rythmée
  (une interaction tous les ~1 s de course) ; mais **peu variée** : 9 sortes, toutes du même registre (casser,
  rebondir), **aucun habitant**, aucune des mécaniques du royaume (colonne d'air, tyrolienne, liane, fleur-rebond,
  courant, plateforme rythmée, interrupteur, course) : elle n'enseigne pas ce que le royaume demande.

### 2.5 Comparaison (ordres de grandeur, inférence)

| | Echo forêt | Echo royaume (hors Gué) | Royaume type d'Odyssey (estimé) | Niveau type d'Astro Bot (estimé) |
| --- | --- | --- | --- | --- |
| Traversée à la course | ~30 s | ~80 s | 30-75 s | 5-15 min de parcours guidé |
| Interaction le long du chemin | ~1 / s | 1 / 4 à 1 / 17 s | ~1 / 2-3 s (pièces, objets, ennemis) | ~1 / 1-3 s |
| Plus long tronçon sans rien | 1 s | 7 à 22 s | ~3-5 s | ~2-3 s |
| Grands objets | 6 souvenirs | 75 Gouttes (≈ 9 / quartier) | 40-90 lunes / royaume | 3-8 robots + pièces de puzzle |
| Natures de défis par zone | 2-3 | 4-6 (dont 1 mécanique nouvelle, posée 1 fois) | 6-10 | 1 idée centrale + 4-6 variations |
| PNJ / zone | 0 | 0 à 3 | 10+ | robots et PNJ partout |

Méthode : traversées mesurées dans le jeu pour Echo ; pour les références, durées de traversée et comptes publics des
guides et vidéos de parcours (marges larges : ce sont des ordres de grandeur pour fixer des cibles, pas des mesures).

**Conclusion** : le nombre de grands objectifs du royaume (75) est du bon ordre ; ce qui manque, c'est **la couche des
3 et 10 secondes** (micro-réactions et interactions entre les sites), **la vie**, **la variété par déclinaison** et
**l'habillage**. La forêt a la cadence mais pas la variété.

---

## 3. Application à Echo v2 (fiche au format `game-design-references.md`)

Problem : royaume vide entre les sites (jusqu'à 22 s de course sans rien, 65-83 % du sol à plus de 2 s de toute
interaction, décor quasi absent) ; mécaniques nouvelles posées une seule fois ; trois quartiers sans habitant ; forêt
dense mais monotone et qui n'enseigne pas le royaume.
Principles identified : boucle 3/10/60 s ; tout ce qui attire l'œil récompense ; une idée par site + variations ; le
monde réagit ; repères en couches ; vie partout ; tension / repos ; récompense de niveau moyen.
What we should implement : règles R1-R12 (§ 4), plan du tutoriel (§ 5), listes par quartier (§ 6), jouets et
collection régionale (§ 7), habillage par `Woodland.ts` généralisé aux biomes (§ 8).
Why : les mesures montrent un écart de 5 à 10× sur la cadence d'interaction et de 250 à 1 700× sur le décor posé entre la forêt
(jugée vivante) et le royaume ; la variété se gagne en déclinant les mécaniques existantes plutôt qu'en multipliant
les systèmes.
Expected player experience : à chaque instant, quelque chose à toucher à portée, un repère à rejoindre au loin, une
silhouette intrigante à mi-distance ; chaque quartier a « son » jouet et ses habitants.
Technical impact : surtout du level design (Kingdom*.ts, KingdomKit) et du décor (Woodland par biome) ; 6 petits jouets
en simulation pure (`Interactive.ts` / `Living.ts`) ; aucune modification des mouvements de Brin.
Performance impact : le décor instancié (une instance par objet, un appel de dessin par sorte, LOD par tranche de 60
cases, imposteurs au loin) est le poste à surveiller : budget § 8 ; les jouets sont des listes de quelques centaines
d'objets, sans allocation par image.

---

## 4. Règles mesurables

Chaque règle a son test (`density.test.ts`) ; « tenu » = vrai test, « à atteindre » = `todo`.

| # | Règle | Mesure | Aujourd'hui | État |
| --- | --- | --- | --- | --- |
| R1 | Jamais plus de **30 cases (≈ 4 s) de course** sans interaction à < 8 cases sur un fil | `longestGap` | forêt 8 ; royaume 51 à 163 | forêt tenu, royaume à atteindre |
| R2 | Sur chaque fil : **≥ 15 interactions / min** de course et **≤ 35 %** du fil nu | `perMinute`, `bare` | 3,5 à 18,5 / min ; 70-92 % nu | à atteindre |
| R3 | Dans chaque quartier : **≤ 35 %** du sol marchable à plus de 15 cases de toute interaction | `empty` | Gué 32 %, autres 65-83 % | à atteindre |
| R4 | **≥ 20 interactions / 10 000 c²** par quartier (le Gué : 21,5) | `per10k` | 5,9 à 14,2 | à atteindre |
| R5 | **≥ 8 sortes** d'interactions hors génériques par quartier, dont **1 signature** absente des autres quartiers et **≥ 3 variations** de cette signature | `sorts` + revue | 5 à 12 sortes, signatures posées 1 à 3 fois | à atteindre |
| R6 | Depuis chaque lanterne : **≥ 5 points d'intérêt à < 60 cases** et **≥ 8 à < 160** (dont 1 monument) | `measureViews` | 6 lanternes sous le seuil | à atteindre |
| R7 | **≥ 2 habitants** par quartier (≥ 1 avec quête), **≥ 3 créatures ambiantes** visibles par écran | `dwellers` + revue | 0 à 3 ; aucune créature ambiante | à atteindre |
| R8 | **Une récompense cachée tous les ~40 cases hors du fil** (cachette, secret, cercle d'éclats) : couvert par R3 avec un rayon de 15 | `empty` | — | à atteindre |
| R9 | **≥ 400 éléments de décor posés / 10 000 c²** autour des zones de jeu (la forêt : 1 722) ; aucun écran sans premier plan | `decor` | 1 à 7 | à atteindre |
| R10 | **Tout ce qui attire l'œil récompense** : chaque silhouette singulière (rocher perché, arbre creux, ruine, épave) porte au moins éclats + cachette | revue (liste des `decor` singuliers sans interaction à < 6) | — | outil à étendre |
| R11 | **Rythme** : sur un fil, alterner ≤ 20 s de passage exigeant et une clairière de repos à jouets ; une découverte majeure (Goutte, habitant, secret, panorama) toutes les **≤ 60 s** de course | revue + temps entre Gouttes le long des fils | — | à mesurer |
| R12 | **Réaction** : chaque action de Brin (pas, saut, atterrissage, frappe, attaque plongeante) fait réagir au moins un élément du décor proche dans ≥ 80 % des écrans (herbe, fleurs, eau, bestioles, buissons) | revue en jeu | forêt : herbe, buissons, eau ; royaume : herbe | à atteindre |

Seuils dérivés de la boucle 3/10/60 s : 30 cases ≈ 4 s ; 15 interactions / min ≈ une toutes les 4 s ; 15 cases de
rayon ≈ 2 s de détour.

---

## 5. Le tutoriel : « Le Bois des Sources »

Rôle : apprendre **tout ce que le royaume demande**, dans l'ordre, chaque idée en quatre temps (sans danger → avec
enjeu → retournée → combinée), en 6 à 8 minutes. La cadence actuelle (une interaction / s, plus long vide 8 cases) est
à **garder** ; on gagne en variété et en vie.

| Ordre | Ce qu'on apprend | Aujourd'hui | À ajouter (emplacement approximatif) | Priorité |
| --- | --- | --- | --- | --- |
| 1 | Courir, sauter, éclats, frapper (cosse, buisson) | Clairière, x 0-30 | Un **habitant d'accueil** (moussin) au départ (x 6) : une réplique, « frappe à côté de moi » enseigne le dialogue | P1 |
| 2 | Champignon-tremplin, attaque plongeante (rebond renforcé) | x 20-30 | Un **jouet de clairière** (§ 7, cloche-champignon) pour récompenser l'attaque plongeante | P2 |
| 3 | Défi de la fleur (rosée chronométrée) | n° 4, x 28 | — (garder) | — |
| 4 | Gué : pierres, nénuphars, tronc navette, eau | x 30-58 | Un **courant d'eau** doux (x 40-50) qui entraîne vers une pierre bonus ; un **poisson-lueur** qui saute (vie) | P1 |
| 5 | Rebord, corniches, saut mural | Cascade x 58-84 | Une **cheminée** courte (2 parois, 6 de haut) près de la grotte : saut mural sans danger | P1 |
| 6 | **Colonne d'air + plané** | absent | Au pied de l'arbre (x 90-100) : colonne d'air vers une branche, puis plané court | P1 |
| 7 | **Tyrolienne** | absent | De la couronne de l'arbre géant vers le bord du Grand Plané (x 115 → 140) : raccourci et récompense | P1 |
| 8 | **Liane** | absent | Haut-Bois (x 120-130) : une liane au-dessus d'un ravin de 4, chemin de rechange au champignon | P2 |
| 9 | **Fleur-rebond en chaîne** (×1,3, ×1,6) | absent | Grand Plané : remplacer le champignon de l'îlot par **deux fleurs-rebonds** en chaîne | P2 |
| 10 | **Plaques et porte** (énigme) | absent | Source (x 186-206) : deux plaques (attaque plongeante) ouvrent la vasque finale | P1 |
| 11 | **Plateforme rythmée** (clignote / bascule) | absent | Entre l'îlot et l'île (x 165-185) : 3 dalles qui clignotent, en alternative aux nénuphars | P2 |
| 12 | Course contre la montre | absent | Borne à la Clairière, arrivée à la cascade (optionnelle, n° 7) | P3 |
| 13 | Ronceurs, gardien | Ronceurs : 4 | Un **mini-gardien** (Grondebois réduit, 1 coup) à l'île de la Source : enseigne « charge → assommé → sauter dessus » | P2 |
| 14 | Carte, journal, lanternes (voyage) | 3 jalons sans nom | Nommer les jalons ; l'habitant d'accueil explique la carte ; écran de fin → « Entrer dans le Royaume » | P1 |

Vie : 2 habitants (accueil et Source), un troupeau de bestioles qui fuit au passage dans la Clairière, poissons au Gué,
oiseaux sur la couronne. Variété visuelle : la clairière fleurie, le gué minéral, la cascade fraîche, le sous-bois
sombre, le lac lumineux : garder une **couleur dominante par zone**.

---

## 6. Le royaume : quoi ajouter, quartier par quartier

Pour chaque quartier : **signature** (une idée, déclinée), **remplir les fils** (tronçons nus du § 2.1), **jouets**
(§ 7), **vie**, **secrets**, **repères**. Coordonnées en cases (x ; z), priorité P1 (lot suivant) à P3.

### 0 · Le Gué des Lanternes (centre) — signature : **lanternes et ponts**
Déjà le plus dense (tenu pour R3, R4). P1 : sortir des 4 fils (Prés, Pic, Ruines, Lac) par des **portes de quartier**
(arche de lanternes, panneau, cachette) à ~40 cases du centre ; P2 : **cloches de lanterne** (jouet : frapper → son et
éclats, les trois sonnées → cosse dorée) sur la place (0 ; 0) ; un 4e habitant marchand de rumeurs (indices de
Gouttes) ; P3 : canards-galets sur la rivière (vie qui s'envole).

### 1 · La Gorge de la Cascade (nord-ouest) — signature : **le courant** (eau qui pousse, soulève, emporte)
Vide 83 %, 0 habitant, 2 vues faibles (pied 0/24, Seuil 4/5).
- Fil (-27 ; 10) → (-71 ; -45) : **gué de pierres** et 2 buissons à baies, un rocher creux (cachette) à (-50 ; -10). P1
- Fil (-129 ; -113) → (-183 ; -181) : 3 **courants d'eau** en rapides le long de la rive (variations : porter, freiner,
  jet vertical `flowY` vers une corniche) + troncs flottants. P1
- **Habitants** : un flûtiau pêcheur au pied (-78 ; -50) (quête « trouver ses trois flotteurs » le long des rapides) ;
  un galet ermite au Seuil. P1
- Jouets : **roue à aubes** (§ 7) contre la paroi (-150 ; -140) ; **geysers** de la paroi. P2
- Secret : niche sous un surplomb (-170 ; -160) à rejoindre par le jet ; cercle d'éclats derrière la cascade (existe).
- Repère du pied : une **arche de pierre naturelle** au-dessus de l'entrée de la gorge (-80 ; -60), visible du Gué. P1
- Vie : poissons qui sautent dans les rapides, hirondelles le long des parois, embruns qui font briller les éclats.

### 2 · Le Haut-Bois (nord) — signature : **la verticalité végétale** (lianes, seau, branches)
- Fil (0 ; -41) → (17 ; -86) et (21 ; -101) → (29 ; -149) : **haies de buissons**, souches-tremplins, 2 lianes au-dessus
  de la rampe (22 ; -92), cercle d'éclats sur un bosquet, une cachette tous les 25 cases. P1
- Variations : liane seule → 3 lianes en chaîne → liane + tyrolienne → liane chronométrée (défi). P1
- 2e et 3e **habitants** au village perché (marchand de graines, enfant-moussin qui joue à cache-cache : quête
  « trouve-moi 3 fois » dans les branches). P1
- Jouets : **fruits-cloches** suspendus (frappe → tombent, roulent, libèrent éclats) ; **ponts de corde** qui ondulent. P2
- Repère de la rampe (vue 0/32 de près) : une **cabane-tremplin** à mi-rampe (15 ; -70). P1
- Vie : écureuils-bogues qui courent sur les branches, oiseaux qui s'envolent au saut, feuilles qui tombent.

### 3 · Le Lac Miroir (est) — signature : **flotter et dériver** (nénuphars, radeaux, îles qui bougent)
29 nénuphars mais 0 habitant ; rive (vue 1/29) ; fil (53 ; 17) → (122 ; -2) nu.
- Fil : **ponton** et barques échouées (cachettes), roseaux à frapper, 2 fleurs-rebonds sur la berge (70 ; 14). P1
- Variations : nénuphar qui s'enfonce → **nénuphar-ressort** (rebond) → **radeau à voile** poussé par une colonne d'air
  horizontale → nénuphars qui s'ouvrent et se ferment (rythme). P1-P2
- **Habitants** : un batelier (passeur vers l'Aiguille, quête « rapporter 4 lanternes flottantes ») à la rive (124 ;
  22) ; un enfant sur l'île du nord. P1
- Jouets : **bouées-cloches** (frapper → son, ondes) ; **poissons-sauteurs** qu'on peut suivre jusqu'à un secret. P2
- Secret : grotte sous l'Aiguille, entrée sous l'eau à marée basse (rythme lent). P3
- Repère : phare de roseaux sur l'île du nord ; reflets de lanternes la nuit.

### 4 · Les Ruines de la Source (sud-est) — signature : **mécanismes anciens** (plaques, portes, dalles rythmées)
Fil le plus nu du royaume : (48 ; 36) → (137 ; 162), **163 cases (22 s)**.
- Fil : jalonner de **ruines avant-postes** tous les ~30 cases : bornes à frapper (éclats), un **mur effondré** à escalader
  (rebords) à (90 ; 70), une **petite porte à plaque** (mini-énigme, cosse dorée) à (110 ; 120), statues à moitié
  enterrées (repères). P1
- Variations : plaque (attaque plongeante) → plaque à tenir (`hold`) → bouton à frapper avec minuterie (`time`) →
  séquence (ordre des plaques, via l'ordre des sons). P1-P2
- 2e **habitant** : un archiviste galet dans la crypte, quête « retrouver 3 fragments gravés ». P1
- Jouets : **colonnes qui pivotent** quand on les frappe (orientent un rayon de lumière vers une vasque) ; **dalles-
  tambours** (chaque dalle une note). P2
- Repère à l'entrée (vue 4/14) : aqueduc qui enjambe le fil à (100 ; 100), visible du Gué. P1
- Vie : lézards-pierres qui filent dans les fissures, chouettes dans la Tour.

### 5 · Les Prés Venteux (sud-ouest) — signature : **le vent** (colonnes d'air, fleurs-rebonds, aigrettes)
1 seule colonne d'air et 3 fleurs-rebonds pour 49 000 c² ; fil (-12 ; 44) → (-89 ; 161) nu sur 142 cases.
- Fil : **chaîne de fleurs-rebonds** sur la pente (-30 ; 70), menhirs-repères tous les ~35 cases avec cercles d'éclats,
  champs de hautes herbes à frapper (aigrettes qui s'envolent et lâchent des éclats). P1
- Variations : colonne fixe → colonne **qui souffle par rafales** (rythme) → colonne mobile (suit la girouette) → course
  de colonne en colonne. P1-P2
- 2e **habitant** : berger de bestioles laineuses (quête « ramener 3 bêtes dispersées » qu'on pousse par la frappe). P2
- Jouets : **cerfs-volants** accrochés aux menhirs (s'y accrocher = petite tyrolienne montante) ; moulinets qui tournent
  au passage. P2
- Vie : troupeau qui broute et s'écarte, papillons en nuées, alouettes qui montent.

### 6 · Le Pic des Vents (ouest) — signature : **monter** (corniches, cheminées, tremplins de roche)
Fil (-38 ; 28) → (-150 ; 30) nu sur 113 cases ; départ de la route (vue 2/16) ; 7 sortes.
- Fil : **éboulis** de blocs (coques à casser, grimpette), un **pont suspendu** au-dessus d'un ruisseau (-90 ; 30), un
  cairn-cachette tous les 35 cases. P1
- Variations le long de la route : corniche → corniche qui s'effrite (rythme `flip`) → cheminée → colonne d'air
  verticale → **tyrolienne de descente** du Belvédère vers les Prés (raccourci, récompense de la montée). P1
- 2e **habitant** : guide de montagne au départ de la route (course « au Belvédère en 50 s »). P2
- Jouets : **cloches à vent** sur la route (sonnent quand on passe vite) ; boules de neige au sommet à faire rouler. P3
- Vie : chèvres-rochers sur les corniches (montrent les sauts possibles), rapaces qui tournent.

### 7 · Les Grottes Lumineuses (sous la Butte) — signature : **la lumière** (cristaux, lueurs, ombres)
5 sortes, 0 habitant.
- **Cristaux-interrupteurs** (frapper → s'allument quelques secondes → révèlent des plateformes de lumière : variation de
  `blink` commandée par le joueur). P1
- Variations : cristal seul → chaîne de cristaux à allumer à temps → cristal porté (faisceau) → noir complet guidé par
  des lucioles. P2
- **Habitant** : un lanternier égaré (quête « rallumer ses 5 lanternes » dans la galerie). P1
- Fil (1 ; 43) → (14 ; 92) : champignons lumineux en ligne (micro-réaction : s'allument au passage), entrée signalée par
  une lueur visible de loin. P1
- Vie : chauves-souris-feuilles qui s'envolent, gouttes qui tintent.

---

## 7. Jouets et mécaniques à créer (originaux)

Tous en simulation pure (sans Three.js), déterministes, testés ; rendu instancié. Ordre = rapport impact / coût.

| # | Jouet | Règle | Utilisé dans | Coût |
| --- | --- | --- | --- | --- |
| J1 | **Plantes réactives** (touffes, fougères, hautes herbes, fleurs) | Se couchent au passage, s'ébrouent à la frappe, lâchent parfois un éclat ou des aigrettes ; vrai « tout réagit » | partout | faible (extension `Grass` / `Foliage` + règle pure de butin) |
| J2 | **Créatures ambiantes** (bestioles, oiseaux, poissons, papillons) | Fuient ou s'envolent quand Brin approche ou saute ; certaines **montrent** un secret (suivre l'oiseau) | partout (≥ 3 / écran) | moyen (`Wildlife.ts` généralisé par biome) |
| J3 | **Cloches et tambours** (cloches de lanterne, dalles-tambours, bouées) | Frapper → son ; une suite juste → cosse dorée ou Goutte ; récompense sonore immédiate | Gué, Ruines, Lac | faible (variante de `switches` avec note et ordre) |
| J4 | **Collection régionale** (8 × 30 « graines de Source » propres à chaque quartier, couleur du quartier) | Récompense de niveau moyen, cachées hors des fils ; compteur par quartier ; 30/30 → Goutte | partout | faible (type `pickup` + journal) |
| J5 | **Cristal-lumière** | Frappé : s'allume `t` s et fait apparaître des plateformes `blink` liées | Grottes, Ruines | faible (drapeau temporaire → `rhythms`) |
| J6 | **Colonne d'air rythmée / mobile** | Souffle par rafales (`period`) ou se déplace le long d'un chemin | Prés, Pic | faible (extension `updrafts`) |
| J7 | **Fruit-cloche suspendu** | Frappé ou touché par une attaque plongeante : tombe, roule sur le relief, éclate en éclats | Haut-Bois, Prés | moyen (petite physique de roulement) |
| J8 | **Roue à aubes / geyser** | Plateforme portée par le courant (variation de `ferry` et `currents.flowY`) | Gorge | faible |
| J9 | **Cerf-volant d'accroche** | Câble montant (tyrolienne inversée tirée par le vent) | Prés, Pic | moyen (variante de `cables`) |
| J10 | **Bête à pousser** | Créature lente qu'on pousse par la frappe vers un enclos (quête) | Prés | moyen |

---

## 8. Décor et ressources

- **Habillage par biome** (cause n° 1 du vide perçu) : généraliser `Woodland.ts` (déterministe, collisions des pièces
  solides, garde-fous « rien sur le chemin ») au relief du royaume, piloté par les marqueurs `biome:*` et
  `forDistrict()` d'`AssetCatalog.ts` (`ressources.md` § 2) :
  Gué (prairie, saules, fleurs, roseaux, `shrub_01/03`, `dandelion_01`) ; Gorge (`rock_face_02`,
  `namaqualand_cliff_02`, `boulder_01`, `dead_tree_trunk_02`, mousse) ; Haut-Bois (forêt dense de la forêt actuelle +
  `root_cluster_01`, `moss_01`, `modular_wooden_pier`, tonneaux, caisses) ; Lac (`island_tree_02`, `jacaranda_tree`,
  `rock_09`, roseaux, ponton) ; Ruines (`ruin_column/wall/arch/steps`, `stone_01`, `periwinkle_plant`) ; Prés
  (`flower_gazania`, `flower_empodium`, `dandelion_01`, `shrub_01`, `boulder_01`) ; Pic (`mountainside`,
  `fir_sapling`, `pine_sapling_small`, `pine_roots`, neige) ; Grottes (cristaux et champignons lumineux procéduraux).
- **Densité visée** : ≥ 400 éléments / 10 000 c² dans un rayon de 40 cases autour des fils et des sites (R9), moins au
  large ; premier plan garanti (touffes, fleurs, cailloux) à < 10 cases de la caméra partout.
- **Budget** : instanciation par sorte, LOD par tranche de 60 cases, imposteurs au-delà de ~150 cases, couvre-sol en
  `Grass` (GPU) plutôt qu'en objets ; plafond indicatif 60 000 instances visibles en haute, 25 000 en moyenne,
  appels de dessin du décor ≤ 250. À valider par l'agent performance.
- **À produire** (`ressources.md` § 2 « reste à produire ») : cristaux et champignons lumineux, cordes et ponts de
  corde, cloches, cerfs-volants, fruits-cloches, créatures ambiantes par biome (silhouettes simples, originales).
- **Son** : une signature sonore par jouet (cloche, tambour, souffle, éclat) et une ambiance par quartier (déjà en
  couches dans `GameAudio.ts`) ; la récompense sonore compte autant que la visuelle.

---

## 9. Top 20 des actions (impact décroissant)

1. Habiller les 8 biomes avec `Woodland.ts` généralisé (R9) — décor (P1).
2. Remplir les **10 tronçons nus** du § 2.1, en commençant par Gué → Ruines (163 c), Gué → Prés (142), Gué → Pic (113) (R1-R2).
3. Créatures ambiantes par biome (J2) : ≥ 3 par écran (R7, R12).
4. Plantes réactives et butin des hautes herbes (J1) (R12).
5. Habitants dans la Gorge, le Lac et les Grottes ; un 2e dans chaque autre quartier (R7).
6. Collection régionale (J4) : 30 par quartier, hors des fils (R3, R8).
7. Décliner chaque signature 3 à 5 fois (§ 6) : lianes du Haut-Bois, colonnes des Prés, courants de la Gorge, mécanismes des Ruines (R5).
8. Repères proches aux 6 lanternes faibles : pied de la gorge, rampe du Haut-Bois, rive du lac, entrée des Ruines, départ de la route, Seuil (R6).
9. Tutoriel : colonne d'air, tyrolienne, plaques et porte, habitant d'accueil (§ 5, P1).
10. Portes de quartier à ~40 cases du Gué (arche, panneau, cachette).
11. Cristal-lumière (J5) pour les Grottes.
12. Cloches et tambours (J3) au Gué et dans les Ruines.
13. Ruines avant-postes le long du fil des Ruines (mur, mini-porte, statues).
14. Tyrolienne de descente du Belvédère vers les Prés (récompense de la montée).
15. Colonne d'air rythmée / mobile (J6) aux Prés et au Pic.
16. Tutoriel : liane, fleurs-rebonds en chaîne, dalles rythmées, mini-gardien (§ 5, P2).
17. « Tout ce qui attire l'œil récompense » : passer en revue chaque `decor` singulier (R10) et y poser éclats + cachette.
18. Fruits-cloches (J7) et roue à aubes (J8).
19. Défis de quartier supplémentaires sur les variations (un 2e défi chronométré par quartier, sur la signature).
20. Cerfs-volants (J9) et bête à pousser (J10).

---

## 10. Checklist de validation (level design, gameplay, décor)

Avant de rendre un lot :
- [ ] `node tools/echo2_density.ts royaume` et `foret` : tableau joint au rapport ; aucune régression sur les
      garde-fous ; les cibles atteintes sont sorties du `todo` dans `density.test.ts`.
- [ ] R1 : aucun tronçon de plus de 30 cases sans interaction sur les fils (liste « tronçons nus » vide).
- [ ] R3 / R4 : vide ≤ 35 %, ≥ 20 interactions / 10 000 c² dans le quartier traité.
- [ ] R5 : la signature du quartier apparaît ≥ 4 fois, sous ≥ 3 formes ; ≥ 8 sortes hors génériques.
- [ ] R6 : depuis chaque lanterne, ≥ 5 points d'intérêt à < 60 cases et un monument au loin.
- [ ] R7 : ≥ 2 habitants (répliques courtes, ≥ 1 quête) ; ≥ 3 créatures ambiantes à l'écran (vu en jeu).
- [ ] R9 : décor posé ≥ 400 / 10 000 c² autour des zones de jeu ; premier plan présent sur chaque capture.
- [ ] R10 : chaque silhouette singulière récompense ; R11 : une découverte majeure ≤ 60 s sur chaque fil ; R12 : les
      actions de Brin font réagir le décor.
- [ ] Rien de solide sur les fils et aux abords des montées (tests de placement existants : `kingdom.test.ts`,
      `forest-decor.test.ts`) ; chaque nouvelle mécanique jouée par le joueur-test (`kingdom-play.test.ts`).
- [ ] Originalité : aucun nom, personnage, objet, son ou visuel repris d'un autre jeu.
- [ ] Performance mesurée par l'agent performance après chaque lot de décor.

## 11. Tests de densité automatisables (spécification)

Implémentés dans `tools/echo2_density.ts` (fonctions pures `spots`, `measureRoute`, `measureAreas`, `measureViews`) et
`tests/echo2/density.test.ts`. À ajouter ensuite :
- **Fils exportés par les quartiers** : remplacer la copie `KINGDOM_ROUTES` par une liste exportée par `Kingdom*.ts`
  (les rubans `trail` en sont la source), pour que l'outil suive les modifications.
- **Distance 3D le long des montées** : mesurer aussi les escaliers en spirale et les routes en hauteur (échantillons
  pris sur les boîtes, pas seulement sur le relief).
- **Temps entre découvertes majeures** (R11) : le long de chaque fil, distance entre Gouttes / habitants / secrets à
  < 20 cases, convertie en secondes.
- **Silhouettes sans récompense** (R10) : `decor` de types singuliers sans interaction ni éclat à < 6 cases.
- **Visibilité avec boîtes** : ajouter les boîtes fixes (`Broad.ts`) au test de ligne de vue.
- **Variété par signature** : chaque quartier déclare sa signature (`signature: ['updraft', 'bloom']`) et le test
  vérifie ≥ 4 occurrences et ≥ 3 formes.
