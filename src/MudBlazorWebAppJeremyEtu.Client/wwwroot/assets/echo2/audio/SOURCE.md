# Sons d'Echo v2 — origine et licence

Fabriqués par `node tools/echo2_audio.ts` (recettes : `tools/echo2-audio/`), d'après la banque
`Scripts/echo2/SoundBank.ts`. Chaque son existe en Opus (`.ogg`, lu par Chrome, Firefox, Edge et Safari récent) et
en AAC (`.m4a`, repli pour Safari ancien) ; `<id>-<n>` est la prise n° n.

- **Synthèse originale** : sons calculés par nos recettes (bruits filtrés, bulles, partiels de verre, de cloche et de
  bois, réverbération ; pluie, tonnerre, gouttes et flaques dans `recipes-weather.ts`), créés pour ce jeu ; domaine
  public (CC0), comme le reste d'Echo v2. Aucun son d'un autre projet n'est repris.
- **Kenney** (kenney.nl), paquet « Impact Sounds » : licence Creative Commons Zero (CC0,
  domaine public, https://creativecommons.org/publicdomain/zero/1.0/) ; crédit facultatif, donné ici : merci Kenney.
  Les fichiers d'origine sont retouchés (hauteur, filtre, couches synthétisées) comme indiqué.

| Son | Prises | Origine |
| --- | ---: | --- |
| `stepGrass` | 5 | Kenney, « Impact Sounds » (CC0, kenney.nl) : footstep_grass_000 à 004, aigu ×1.1, passe-bas 9000 Hz |
| `stepDirt` | 5 | Kenney, « Impact Sounds » (CC0, kenney.nl) : footstep_snow_000 à 004, aigu ×0.94, passe-bas 4500 Hz |
| `stepStone` | 5 | Kenney, « Impact Sounds » (CC0, kenney.nl) : footstep_concrete_000 à 004, aigu ×1.12, passe-bas 10000 Hz |
| `stepWood` | 5 | Kenney, « Impact Sounds » (CC0, kenney.nl) : footstep_wood_000 à 004, aigu ×1.1, passe-bas 9000 Hz |
| `stepWater` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `stepPad` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `jump` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `landHeavy` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `skid` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `pivot` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `crouch` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `grab` | 3 | Kenney, « Impact Sounds » (CC0, kenney.nl) : impactSoft_medium_000 à 002, avec un frottement synthétisé |
| `climb` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `glideOpen` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `glideWind` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `swing` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `hit` | 3 | Kenney, « Impact Sounds » (CC0, kenney.nl) : impactPunch_medium_000 à 002 |
| `poundStart` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `poundImpact` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `dive` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `hurt` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `splash` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `respawn` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `spring` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `stomp` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `foeDefeat` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `foeStep` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `huskBreak` | 3 | Kenney, « Impact Sounds » (CC0, kenney.nl) : impactWood_light_000 à 002, avec craquements synthétisés |
| `shellBreak` | 3 | Kenney, « Impact Sounds » (CC0, kenney.nl) : impactWood_heavy_000 à 002, avec craquements synthétisés |
| `goldenBreak` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `bushRustle` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `padSink` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `logBump` | 2 | Kenney, « Impact Sounds » (CC0, kenney.nl) : impactWood_heavy_003 et 004 (plus grave), avec clapot synthétisé |
| `floatLoop` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `checkpoint` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `shard` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `dew` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `memory` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `leafGain` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `trialStart` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `tick` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `tickUrgent` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `trialWon` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `trialFail` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `goal` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiMove` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiConfirm` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiBack` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiToggle` | 2 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiOpen` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `uiClose` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `windLeaves` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `insects` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `river` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `waterfall` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `lake` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `source` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `bird` | 8 | Synthèse originale (tools/echo2-audio), domaine public |
| `firefly` | 3 | Synthèse originale (tools/echo2-audio), domaine public |
| `rainLeaves` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `rainGround` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `rainWater` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `rainRock` | 1 | Synthèse originale (tools/echo2-audio), domaine public |
| `drip` | 6 | Synthèse originale (tools/echo2-audio), domaine public |
| `thunder` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `stepWet` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
| `puddle` | 4 | Synthèse originale (tools/echo2-audio), domaine public |
