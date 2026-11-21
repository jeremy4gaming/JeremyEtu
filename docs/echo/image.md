# Echo v2 — Image « cinéma » et démarrage sans à-coup

Date : 21 novembre 2026. Base : `a4903b5`. Référence étudiée : le travail d'Anderson Mancini (ektogamat), surtout
« threejs-conference » (MIT) ; techniques adaptées en TypeScript, aucune ressource reprise (voir `credits.md`).
Règles générales : `rendu-webgpu.md`.

## Démarrage (`Warmup.ts`, `Loader.ts`, `wwwroot/echo2/index.html`)

1. L'écran de chargement est dans la page (visible avant tout script) : anneau doré, pourcentage, état en français
   (« Préparation du moteur graphique… », « Chargement de la forêt… 12 / 37 », « Préparation des matières… »,
   « Mise en lumière… »), puis un cercle qui s'ouvre sur la scène. Progression réelle (gestionnaire de chargement de
   Three.js pour les fichiers, puis étapes de compilation).
2. Limites WebGPU demandées comme la référence : `maxColorAttachmentBytesPerSample` jusqu'à 64 si la carte l'offre,
   pas de pochoir (`stencil: false`).
3. Chemin critique : `compileAsync` de ce que voit la caméra de départ (terrain, végétation, Brin…), pour chaque passe
   de la chaîne (même cible, mêmes sorties MRT). Rien d'autre ne dessine pendant ce temps (ni la carte de la pluie, ni
   l'image). Puis trois images rendues derrière l'écran (cartes d'ombre, eau, passes d'image), et le jeu démarre.
4. Différé : chaque objet de la scène, sans élagage, une image sur deux ; Three r187 compile par petits lots de 8 ms.
   La netteté adaptative ignore cette période.
5. Changer de préréglage en jeu : l'image se fige avec un badge « Préparation de l'image… » le temps de la
   précompilation, au lieu de geler la page.

Limites connues de Three r187 (contournées) : une matière qui lit l'image (eau, verre : `backdropNode`,
transmission) tente une copie invalide en précompilation → elle est cachée le temps de la projection et se compile à
sa première image ; la passe à contexte d'occlusion (ultra) met plus de dix secondes en `compileAsync` → elle se
compile d'un coup derrière l'écran de chargement (ou le badge) ; chaque lot de compilation remet les sorties MRT de
l'appel → la chaîne repart toujours de l'écran (`setRenderTarget(null)`, `setMRT(null)`).

## Budgets par appareil (`PerfProfile.ts`, `AdaptiveScale.ts`)

| Appareil | Netteté max | Adaptative | Reflet d'objectif | Profondeur de champ | Occlusion |
| --- | --- | --- | --- | --- | --- |
| Ordinateur | 3 | oui | oui | oui (ultra) | oui (ultra) |
| Safari (macOS) | 1,5 | non | oui | non | oui (ultra) |
| Android | 1,5 | oui | non | non | non |
| iPhone, iPad | 1,25 | non | non | non | non |

Netteté adaptative (option « Netteté adaptative », activée) : deux secondes sous la cible (50 i/s, ou 90 % de la
limite choisie) → × 0,85, jusqu'à 60 % ; jamais de remontée seule ; remise à 100 % quand le préréglage ou l'échelle
change. Elle multiplie l'« Échelle de rendu » des options sans la modifier.

## Chaîne d'image (`Post.ts`)

| Préréglage | Ajouts |
| --- | --- |
| basse | rendu direct |
| moyenne | étalonnage, SMAA, grain |
| haute | + halo sélectif (sortie émissive MRT + reflets HDR > 3), reflet d'objectif, aberration chromatique des bords |
| ultra | + GTAO (pré-passe de normales 8 bits, sans transparents ni calques `particles`/`rain`/`veils`) et profondeur de champ sur Brin |

- Reflet d'objectif (`LensFlare.ts`) : éblouissement chaud, étoile fine, cinq fantômes et un anneau, voile léger ; la
  visibilité du soleil se lit dans la profondeur (13 points), tout sur le GPU.
- Profondeur de champ (`Dof.ts`) : flou gaussien à demi-résolution ; net jusqu'à ~2 fois la distance de Brin, flou
  franc vers 4 fois ; le très proche de l'objectif aussi.
- Calques partagés (`Layers.ts`) : `LAYER.particles`, `LAYER.rain` (`RAIN`), `LAYER.veils`, `LAYER.rainMap`
  (`RAIN_MAP`). Un objet de pluie doit être sur son seul calque (`layers.set(RAIN)`) pour sortir de l'occlusion.

## Ambiances (`Look.ts`, option « Ambiance de l'image »)

« Celle du niveau » (la forêt : Matin doré), Matin doré, Sous-bois frais, Fin du jour, Neutre. Tout en uniformes :
balance et exposition (linéaire), puis noirs relevés, virage partiel (ombres bleutées, hautes lumières dorées pour le
matin), saturation 1,07, contraste 1,07, vignettage 0,3, grain 0,022 (tons moyens), aberration 0,35 (≈ 1 pixel dans les
coins).

## Lumière

- Contour (`RimLight.ts`) : lumière dorée derrière Brin, décalée à droite de l'écran et en hauteur ; seules ses
  matières la reçoivent (liste de lumières propre : soleil, ciel, contour), le décor jamais. Coupée en basse.
- Ombres (`Shadows.ts`) : cascade proche à chaque image ; la 2ᵉ une image sur deux, les suivantes une sur quatre en
  alternance, ou tout de suite si la caméra a tourné (0,75° / 1,5°) ou avancé (0,4 m / 1 m).

- Changer de préréglage en jeu : la préparation est bornée à 2 s (au-delà, le reste se compile au rendu, sous le
  badge). Moyenne ↔ haute (même nombre de cascades) : les cartes d'ombre sont redimensionnées sur place, sans
  recompiler les matières (avant : 3 à 9 s de gel).

## Mesures (MacBook, écran 120 Hz, Chrome, départ du niveau, onglet visible, 6 s après 14 s de jeu)

| | avant (`a4903b5`) | après |
| --- | --- | --- |
| Haute : i/s, 1 % low | 102, 69,5 | 96–101, 55–86 (beau temps) ; 88–90, 44–60 avec la météo de l'autre agent |
| Haute : appels de dessin | 480 | 376 |
| Ultra : i/s, 1 % low | 53, 43 | 56, 52–53 |
| Ultra : appels de dessin | 821 | 630 |
| Haute : première image / jeu sans à-coup | 1,6 s / 2,1 s (à-coup de 186 ms) | 3,5 s / 3,7 s, aucun à-coup ensuite |
| Ultra : première image / jeu sans à-coup | 3,6 s / 4,8 s (gel de 1,2 s) | 4,7–5,3 s, aucun à-coup ensuite |
| Passage en ultra en jeu | gel de 1,2 s | 1,6–3 s sous le badge, menu ouvert, aucun gel de la page |
| Reflet d'objectif | — | coût non mesurable (écart dans le bruit) |
