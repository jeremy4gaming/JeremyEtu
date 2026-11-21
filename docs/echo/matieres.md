# Echo v2 — Charte des matières

Date : 21 novembre 2026. But : que Brin, les objets de jeu, les créatures et les objets fabriqués aient la même
qualité de matière que le décor numérisé (Poly Haven, PBR) du Bois des Sources, sans perdre leur lisibilité de jeu.
Code : `Scripts/echo2/Materials.ts` (la charte en code), `BrinLook.ts`, `PlayLook.ts`, `PropLook.ts`, `PickupView.ts`.
Règles de rendu générales : `rendu-webgpu.md`.

## 1. Densité de texels

- **512 texels par mètre** pour tout ce qui est à portée de jeu (`TEXELS_PER_METER`) : les textures numérisées du décor
  sont posées à 1k pour environ 2 m ; le détail procédural de Brin et des objets suit la même finesse (motifs de 2 mm
  au moins).
- Plus fin que le pixel, un relief s'efface (`footprint(freq)`, d'après `fwidth` de la position) : aucun scintillement
  au loin, et pas de motif « bruit » visible de près.

## 2. Familles de matières

Rugosité (plage) et profondeur du relief fin, en mètres (`FAMILY`). Métal : 0 partout, sauf la feuille d'or de la
cosse dorée (0,9).

| Famille | Rugosité | Relief | Exemples |
| --- | --- | --- | --- |
| Bois (scié, tourné, huilé) | 0,55 – 0,85 | 1,5 mm | panneau, poteau et chapeaux de lanterne, cosses |
| Écorce | 0,80 – 0,97 | 4 mm | troncs, tronc flottant, radeau, bottes de Brin |
| Végétal (feuille, pétale, tige) | 0,45 – 0,70 | 0,4 mm | feuille-chapeau, buissons, fleur, nénuphar |
| Pierre | 0,70 – 0,95 | 3 mm | rochers, arche, vasque |
| Tissu (feutre, toile) | 0,75 – 0,95 | 0,4 mm | tunique, cape, culotte |
| Peau | 0,48 – 0,62 | 0,2 mm | visage et mains de Brin, peau des Ronceurs (0,52 – 0,82) |
| Cheveux | 0,35 – 0,50 | 0,6 mm | mèches de Brin |
| Cuir | 0,50 – 0,72 | 0,5 mm | ceinture, gants |
| Champignon | 0,40 – 0,65 | 1 mm | chapeau, pied (jusqu'à 0,85 pour les lamelles) |
| Cristal | 0,04 – 0,12 | — | éclats |
| Eau | 0,02 – 0,08 | — | rosée, eau du niveau |
| Papier | 0,70 – 0,90 | 0,3 mm | lanternes |

La couleur garde l'identité (palette de Brin, accents jouables du guide de style) ; on n'ajoute que des variations
physiques (fibres, pommelé du feutre, mèches, cernes).

## 3. Effets réservés

| Effet | Où | Où jamais |
| --- | --- | --- |
| Vernis (`clearcoat`) | ce qui est vraiment poli ou ciré : œil de Brin, coque de noix (0,5), cosse (0,3, mat), cosse dorée, baies, chapeau humide du champignon (0,3), cristaux, souvenirs | la nature du décor, les tissus, la peau |
| Velours (`sheen`) | tissus (tunique, cape, culotte), pétales, papier, peau de prune des Ronceurs | bois, pierre, cristal |
| Reflet anisotrope | cheveux de Brin (tangentes le long des mèches) | ailleurs |
| Translucidité (`backlight`) | feuilles (chapeau, collerette, buissons), pétales, tige, papier de lanterne, chapeau de champignon, baies | objets épais et opaques |
| Diffusion sous la surface (`subsurface`) | peau de Brin, chair des baies et du champignon, Ronceurs | bois, pierre, tissus |
| Transmission réelle | éclats (0,6), rosée (0,6), souvenirs (0,7), en ultra seulement | tout le reste |
| Liseré de lisibilité (`rim`) | objets de jeu et créatures, discret (0,06 sur Brin, 0,12 à 0,5 sur les objets) | décor |

Translucidité et diffusion sont des approximations peu coûteuses (lumière du soleil ajoutée en émission selon la
direction de vue et la limite d'ombre) : elles ne sont pas ombrées, d'où leurs doses faibles.

## 4. Lisibilité de jeu

- Les objets de jeu restent un peu plus saturés et chauds que le décor (guide de style, règle 4) ; ce qui se ramasse
  luit (lueur propre modulée par l'orientation des facettes, pour garder le modelé).
- Un liseré de Fresnel léger détache les objets et les créatures du décor sans contour dessiné.
- Formes : plus aucune facette ni primitive nue sur un objet organique. Profils tournés à 48–96 segments, sommets
  soudés (`mergeVertices`, sans couture de révolution), normales de Brin lissées par angle (55°). Les cristaux gardent
  des facettes nettes (biseautées) : c'est leur nature.

## 5. Qualité et coût

| Préréglage | Relief fin | Translucidité, diffusion | Transmission |
| --- | --- | --- | --- |
| basse | coupé (`detailGain` = 0) | oui | verre simulé |
| moyenne, haute | oui | oui | verre simulé (`fakeGlass`) |
| ultra | oui | oui | réelle (réfraction de l'image, absorption, dispersion légère des éclats) |

`setMaterialQuality()` est appelé avec les autres réglages vidéo (`View.ts`). Passer en ultra recompile les matières
transmissives une fois (à-coup d'environ une seconde).

Mesuré (MacBook, écran 120 Hz, Chrome, départ du niveau, onglet visible, 2 × 6 s, même méthode pour la référence
`1b837e8`) : haute 104-108 → 109-111 i/s (pas de régression ; 120 sur les vues rapprochées) ; ultra 59-61 → 56 i/s
(la transmission réelle coûte environ 4 i/s ; cible ≥ 50 tenue).

## 6. Pièges

- `pow(x, n)` sur un `x` négatif donne NaN en WGSL : le halo HDR en fait une grosse tache blanche. Toujours borner
  (`saturate`, `clamp(0, 1)`, `abs`) ou multiplier (`x * x`).
- `bumpMap()` de Three ne marche qu'avec une texture : pour un relief procédural, `bumpNormal()` (gradient de surface
  de Mikkelsen par dérivées d'écran).
- Une matière par sorte d'objet, pas par instance (le chapeau du champignon est unitaire et mis à l'échelle) : chaque
  variante de constantes est un nouveau programme GPU.
