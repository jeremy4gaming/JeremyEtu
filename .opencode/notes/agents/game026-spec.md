## 3. Spec complète

### Identité
- **id :** `arches-de-lune`. Il contient `arches`, qui ne recoupe aucun id existant.
- **name :** « Les arches de lune »
- **biome :** « Ruines au clair de lune »
- **subtitle :** « Un vieil aqueduc descend en terrasses vers la nuit claire. »
- **difficulty :** 4. L'API trie par difficulté, donc le niveau vient après l'oasis. Le sous-titre de l'oasis contient « dernière » : GameDirector peut le changer s'il le souhaite, ce n'est pas obligatoire.
- **length :** 232

### Palette

| Champ | Valeur |
| --- | --- |
| skyTop | `#0b0a24` |
| skyBottom | `#6d63a2` |
| distantColor | `#8f86c6` |
| midColor | `#3f3866` |
| groundColor | `#62578f` |
| accentColor | `#ffc47e` |

`distantColor` n'est lu par aucun code de rendu aujourd'hui ; la valeur est gardée pour la cohérence. `midColor` est volontairement plus sombre que `groundColor`. `Environment.js` s'en sert comme couleur de pente : les marches raides s'assombrissent et les paliers restent clairs, ce qui rend les terrasses lisibles.

J'ai calculé les contrastes WCAG sur les albédos, avec la même méthode pour les quatre biomes. Le rider est approché par son GLB ombré à 0,78 : manteau `#697c89`, planche `#c6a57a`, écharpe teintée par l'accent. Ces valeurs ignorent éclairage, brouillard et tone mapping : il faut les confirmer par captures.

| Fond (couche) | Manteau | Planche | Écharpe |
| --- | --- | --- | --- |
| Crête proche `#51487b` | 1,89 | 3,54 | 5,25 |
| Ciel à hauteur du rider `#5c538a` | 1,58 | 2,96 | 4,40 |
| Horizon `#6d63a2` | 1,22 | 2,29 | 3,40 |
| Minimum des biomes actuels | ≈1,12–1,35 | 1,02–1,63 | 1,38–2,13 |

- Pour les trois éléments du rider, le pire cas est meilleur qu'ailleurs.
- **Sol contre crête proche :** 1,28 en albédo (oasis 1,37), environ 1,8 une fois le sol éclairé. C'est le point à surveiller en capture.
- La lisibilité des éclats (laiton métallique) de nuit est un risque. La réponse proposée : de l'émissif sur la matière existante, décrit plus bas.

### Rythme du terrain : « escaliers »
Deux doubles marches, séparées par une grande remontée. Le plateau de la bifurcation (46–68) est presque plat. Le premier bord de marche (68) tombe juste après la fourche (62) : sur la voie basse, on plonge sous l'aqueduc qui monte.

```json
"terrain": [{"x":0,"y":0},{"x":14,"y":0.2},{"x":19,"y":-2},{"x":34,"y":-2.3},{"x":46,"y":0.8},{"x":68,"y":0.5},{"x":73,"y":-1.7},{"x":88,"y":-2},{"x":94,"y":-3.9},{"x":108,"y":-4.1},{"x":120,"y":-0.4},{"x":132,"y":1.6},{"x":152,"y":1.3},{"x":157,"y":-0.8},{"x":174,"y":-1.1},{"x":179,"y":-3},{"x":196,"y":-3.3},{"x":208,"y":-0.2},{"x":222,"y":0.4},{"x":238,"y":0}],
"pickups": [{"x":28,"y":1.6},{"x":40,"y":2},{"x":85.5,"y":4.6},{"x":100,"y":2},{"x":136,"y":2.2},{"x":149.5,"y":4.6},{"x":171.5,"y":4.6},{"x":204,"y":2}]
```

Les bords de marche, relatifs au tour, sont à x = 14, 68, 88, 152 et 174.

**Ce que la simulation confirme.** Elle utilise le vrai code, avec l'amplitude de relief actuelle du désert (1,0 ; la cible est 0,7).
- Coutures entre tours : les écarts de hauteur et de pente passent les seuils des tests.
- Pente maximale 0,66 (canyon 0,91, oasis 1,02). Hauteurs de −4,84 à 2,06.
- Le test du saut court atterrit à 63,28, dans la fenêtre [62, 66).
- Les règles de placement des éclats passent : les deux premiers sont atteignables sans sauter, puis trois au sol et trois en hauteur.
- Chaque éclat en hauteur se ramasse sur 29 à 53 combinaisons de saut (charges 0 à 1) à 7,2, 10, 13 et 16 u/s.

**Point ouvert : la vitesse.** Sans aucun saut, le rider reste environ 5,3 s par tour à la vitesse plancher, contre 3,2 à 4,0 s pour les trois niveaux actuels. WorldGeneration devrait viser 4,5 s ou moins, par exemple en raccourcissant la remontée 108→132, avec la même simulation comme test d'acceptation.

**Ce qui découle du code :**
- Au sol, le rider suit le terrain, donc une marche descendue sans sauter ne pénalise pas.
- Sauter sur une descente donne un bonus vertical (`max(0,−slope)·1,4`).
- Le terrain boucle tous les 232 et les actes durent 240 : l'alignement fourche/terrasse ne vaut que pour le premier tour, ensuite il dérive de 8 unités par tour.

### Principes de placement des éclats
- **Deux premiers éclats :** au sol, avant 62 (40 reste à distance du guide placé à 44).
- **Éclats en hauteur (y = 4,6) :** 2,5 unités avant chaque bord de marche. On les ramasse au sommet d'un saut lancé sur le plateau, puis on survole le palier.
- **Éclats au sol :** sur les paliers de réception et dans les remontées, loin des éclats de voie haute et basse générés par le code (90, 110, 142).

### Props et repères (réutilisation d'abord)
- **Palette de props `ruins` dans `Scenery.js`, avec les ambiances d'acte associées :**

  | Ambiance | Prop mis en avant |
  | --- | --- |
  | Colonnade du silence | `DesertShrine` |
  | Terrasses d'argent | `CanyonColumn` |
  | Aqueduc endormi | `CanyonArch` |
  | Cour des lanternes | `OasisLantern` (déjà animé) |
  | Veille des étoiles | aucun prop propre : `variant % 4` donne 0, donc `DesertShrine` revient |

  Props sans variantes : `DesertArch`, `DesertCairn`, `CanyonRib` (petit), `OasisStone`.
- **Repères de fourche :** le code par défaut met déjà `OasisLantern_03` ; ça suffit.
- **Aqueduc :** un nouveau nœud `RuinsPier` (octogonal, base évasée, une seule maille, un seul matériau). Il est placé en `InstancedMesh`, tous les 12 unités de 86 à 146 dans l'acte, hors rampes, à z −3,1, derrière le tablier (z −2,57 à −3,03) et derrière le rider (z 1). Échelle verticale : hauteur de la voie haute moins le sol, plus 0,6.
- **Repères de bord de marche :** un `DesertCairn` (une seule maille) à 1 unité avant chaque bord, à z −3,6, à l'échelle 0,45.
- **Héros d'acte (x = 20) :** un nouveau nœud `RuinsMoonGate`. C'est un anneau de voussoirs de rayon environ 2, avec un voussoir manquant, sur deux socles. Si l'asset n'est pas prêt : `CanyonArch_11` à l'échelle 2,4.
- **`Landmarks.js` :** 6 emplacements au lieu de 8, silhouettes moins hautes (masses d'éboulis), pour laisser le ciel dégagé.

### Lumière, ciel, brouillard, particules (réglages propres au biome)
- **Plafond du cycle jour/nuit :** `nightFactor` limité à 0,35 et `sunsetFactor` à 0,15, pour que le violet ne vire ni au noir ni à l'orange.
- **Lune :** le disque et la couronne solaires existants, teintés `#e9ecff`.
- **Étoiles en shader :** grille aléatoire, seuil environ 0,985, visibles seulement entre 0,42 et 0,95 de hauteur d'écran (au-dessus du terrain, sous le HUD). Scintillement de 0,6 à 1,0, couleur `#dfe3ff`. Nuages réduits de moitié.
- **Lumière hémisphérique :** ciel `#b4acec`, sol `#6a4a2e` (rebond chaud), intensité 1,2.
- **Lumière directionnelle :** lune `#cdd2ff`, intensité × 0,65.
- **Matériau « Relic brass » partagé :** émissif = accent × 0,45, uniquement pendant ce niveau, remis à zéro à la sortie. Éclats, lanternes et bandes des stèles s'allument alors en chaud.
- **Brouillard :** `FogExp2(skyBottom)` existe déjà, donc pas de changement. Une densité plus forte demanderait de toucher `Journey.razor.js` : optionnel.
- **Particules :** les traînées actuelles prennent l'accent ambre et deviennent des braises. Les poussières ambiantes sont reportées, car `Particles.js` est pris par GAME-025.

### Musique (données originales, samples existants)
La mineur, avec un accord de mi majeur (mineur harmonique) pour la cadence. Tempo 128 contre 136–144 ailleurs. Lead cordes (violon), contrechant flûte ; la harpe garde les contretemps.

```js
'arches-de-lune': { lead: 'strings', counter: 'flute', tempo: 128,
  // Am - F - C - G / Am - F - Dm - E
  chords: [[45,52,57,60,64],[41,48,53,57,60],[48,55,60,64,67],[43,50,55,59,62],
           [45,52,57,60,64],[41,48,53,57,60],[38,45,50,53,57],[40,47,52,56,59]],
  melody: [24,null,19,16,null,12,14,null, 16,null,19,21,null,19,16,null,
           19,24,null,21,19,null,16,14, 12,null,14,16,19,null,12,null],
  answer: [12,16,19,null,24,19,null,17, 16,null,12,14,16,null,21,19,
           21,19,16,null,14,12,null,14, 16,null,19,24,19,16,12,null],
  bass: [0,0,0,7,0,7,12,7], offbeat: [4,3,2,3] }
```

- J'ai vérifié toutes les notes : elles sont dans la tonalité, et la correction de tierce mineure existante s'applique. Les notes jouées vont de 50 à 69 pour le violon et de 65 à 76 pour la flûte ; toutes les notes du lead et du contrechant sont à 10 demi-tons ou moins du sample le plus proche.
- **Risque :** `pause()` traite les voix 'strings' comme des nappes tenues. MusicAgent doit vérifier la reprise après pause, ou basculer le lead sur 'harp'.

### À ne pas faire
- Pas de sable scintillant ou spéculaire, pas de fresques de glyphes, pas de montagne avec rayon de lumière comme but (Journey).
- Pas de ballons à rebond, lianes à grinder, wall-ride, lémuriens, tempêtes ou étoiles filantes comme événements (Alto). Le ballon flottant existant des dunes est antérieur : à surveiller, mais ne pas le reproduire ici.
- Pas d'épaves de vaisseaux, de masques, de moto flottante ni de style au trait (Sable). Pas de géométrie impossible.
- Pas de lucioles : elles appartiennent déjà à l'oasis (« Rives des lucioles »).
- Pas de nom « pont brisé ».
- Pas de nouveau champ JSON (le serveur les supprimerait), pas de texture, pas de nouveau sample.
- Pas de silhouette opaque dans le couloir jouable : c'est la leçon du Horizon Fold.

### Critères d'acceptation
- Tous les tests existants passent pour ce niveau.
- Nouveaux tests : atteignabilité des éclats en hauteur par un saut, et durée à la vitesse plancher de 4,5 s ou moins.
- Captures desktop et portrait : à la fourche, sous l'aqueduc, et avec le plafond de nuit.
- Draw calls au plus +8 par rapport aux falaises au même x ; FPS équivalent.

---

## 4. Fichiers à modifier par agent, avec les conflits

| Agent | Fichiers | Notes |
| --- | --- | --- |
| **WorldGeneration** (en premier) | `App_Data/journey-levels/arches-de-lune.json` et `wwwroot/journey-levels/arches-de-lune.json` (identiques) ; `wwwroot/js/journey/WorldSequence.js` ; `tests/journey-core.test.mjs` | Dans `WorldSequence.js` : `biomeKind()`, `moods.ruins`, `phraseCache.ruins`, sel 157 dans `rewardOffset` et `actVariant`, amplitude 0,7. Dans les tests : `levelFiles`, liste des sels de biome, nouveaux tests d'éclats et de vitesse plancher. Aujourd'hui, un id inconnu retombe silencieusement sur « desert ». `Scenery.js`, `Terrain.js` (et sans doute le runtime) importent `WorldSequence.js?v=5` : la montée de version touche `Journey.razor.js`. |
| **Asset** | `tools/build_journey_assets.py` (nœuds `RuinsPier` et `RuinsMoonGate`, matériaux existants) ; `models/journey/scenery.glb` ; `wwwroot/js/journey/Assets.js` (`scenery.glb?v=7`) ; `.opencode/notes/asset-inventory.md` | Le script régénère tous les GLB sauf avec `--sky-only`. Il faut vérifier que rider, sandstone et landscape restent identiques, ou ajouter une option « scenery seul ». |
| **ArtDirection** | Couleurs du JSON (avec WorldGeneration) ; `wwwroot/js/journey/Scenery.js` (palette `ruins`, héros, piliers, repères de bord) ; `wwwroot/js/journey/Landmarks.js` (`biomeKind`, 6 emplacements) ; validation par captures | Dépend de `biomeKind()` et des nœuds GLB. |
| **Environment** | `wwwroot/js/journey/Environment.js` (étoiles, teinte lune, plafonds nuit et coucher, lumières hémisphérique et directionnelle, émissif du laiton posé et remis à zéro, nuages réduits) | Aucun conflit de fichier avec ArtDirection. Le brouillard par niveau vivrait dans `Journey.razor.js` : à reporter. |
| **Music** | `wwwroot/js/journey/Music.js` (`THEMES['arches-de-lune']`) ; `tests/journey-music.test.mjs` | Le test affirme `themes.length === 3` : passer à 4 et ajouter la vérification de distinction. GAME-024 est en cours sur `Music.js` : attendre son intégration, qui peut changer le schéma de `THEMES`. |
| **GameDirector (vague B)** | `Pages/Journey/Journey.razor.js` (`standaloneLevels` et versions d'import) ou le manifeste GAME-016 | `Journey.razor.js` appartient à GameplayAgent pendant la vague A. GAME-016 (TechnicalQaAgent) peut remplacer la liste codée en dur : l'enregistrement doit viser le manifeste une fois intégré. |

Ordre conseillé :
1. WorldGeneration, puis Asset.
2. ArtDirection et Environment en parallèle (fichiers disjoints) ; Music en parallèle après GAME-024.
3. GameDirector intègre, puis QA fait captures et mesures.

Hors périmètre : `Particles.js` (GAME-025), le contrat serveur (aucun changement) et `package.json`.
</task_result>
