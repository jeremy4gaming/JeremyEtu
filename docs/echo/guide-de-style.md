# Echo — guide de style visuel

Date : 15 novembre 2026. Établi après l'étude de 1 695 captures d'un grand jeu de plateforme 2D peint à la main
(catégorie d'images de RayWiki) et des captures du guide IGN. On en retient des **principes** ; aucun personnage,
décor, motif, tracé de niveau ni couleur exacte n'est repris. Tout ce qui est modélisé dans `tools/blender/` reste original.

## 1. Les sept règles

1. **Une teinte dominante par niveau.** Tout le décor (fond, terrain, avant-plan) baigne dans une seule famille de
   couleurs : vert-jade brumeux, bleu lagon, indigo d'orage. Les écarts de teinte sont réservés aux choses jouables.
2. **Trois valeurs, pas trois couleurs.** Fond clair et brumeux ; plan de jeu en valeurs moyennes, plus contrasté ;
   avant-plan presque noir et flou. On doit lire la route en noir et blanc.
3. **Les plateformes sont des masses, pas des coupes.** Un dessus éclairé (mousse, herbe, givre), un corps arrondi qui
   plonge dans l'ombre vers le bas, des racines ou des lianes qui pendent. Jamais de strates géologiques bariolées.
4. **Le jouable est saturé et chaud.** Héros, ennemis, éclats, cages, interrupteurs : couleurs franches, contours nets,
   petites lueurs. Ils ressortent sur le décor lavé.
5. **Profondeur atmosphérique.** Brume colorée entre chaque plan ; rayons de lumière obliques ; particules (pollen,
   bulles, flocons) qui flottent devant le fond.
6. **Avant-plan cadrant.** Grandes silhouettes sombres et floues (feuilles, roseaux, cristaux) dans les coins et en bas,
   en parallaxe rapide, qui ne cachent jamais la ligne de marche.
7. **Formes organiques.** Courbes, troncs tordus, plateformes qui épousent des branches ou des rochers ; aucun bord droit
   visible sauf sur les objets fabriqués (planches, tuyaux).

## 2. Palettes par monde

| Monde | Brume / fond | Terrain (dessus → ombre) | Avant-plan | Accents jouables |
| --- | --- | --- | --- | --- |
| Jardins | vert-jade pâle `#a9cdb4` | mousse `#7fae4e` → jade `#3d6448` → teal profond `#1d3a40` | `#0b1d15` | ambre, rouge cerise, or |
| Marées | lagon `#8fd3d6` | pierre de quai `#a9b8a8` → vert d'eau `#3f6f6c` → bleu nuit `#14303a` | `#08191f` | corail, jaune, cuivre |
| Orage | indigo `#7b86c9` | givre `#d8ecff` → ardoise `#4b5a96` → nuit `#151a3c` | `#0a0d24` | blanc électrique, magenta, or |

## 3. Où chaque règle vit dans le code

| Règle | Fichier |
| --- | --- |
| Tuiles de terrain (masses, mousse, ombre vers le bas) | `tools/blender/tr_<monde>.py` → `wwwroot/img/echo/<monde>/ground_*.webp` |
| Lavis du terrain vers la teinte du monde | `Scripts/echo/game/TerrainSkinLook.ts` |
| Saturation et étalonnage globaux | `Scripts/echo/game/postfx/Themes.ts` |
| Avant-plan | `Scripts/echo/game/worldview/Fringe.ts` |
| Fonds en couches | `tools/blender/bd_<monde>.py` → `bd_*.webp`, `backdrop.json` |

## 4. Ordre de refonte

1. Tuiles de terrain des trois mondes (la plus grande surface à l'écran).
2. Fonds : lavis vers la teinte, brume entre les couches, rayons.
3. Héros : silhouette plus lisible (contour, couleurs franches), caméra un peu plus proche.
4. Ennemis, éclats, cages, interrupteurs : saturés, avec une petite lueur.
