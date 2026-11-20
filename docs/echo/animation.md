# Echo v2 — étape 3 : l'animation (le vrai Brin)

Statut : **Brin animé dans la salle d'essai, à valider** (18/11/2026).

## Le modèle

- `wwwroot/models/echo2/brin.glb` (3,5 Mo) : le Brin validé à l'étape 1 (voleur KayKit CC0 recoloré, cheveux courts,
  sans boucles d'oreilles, feuille-chapeau et collerette accrochées aux os de la tête et de la poitrine) avec les
  **76 animations** du pack.
- Produit par `tools/blender/brin_export.py` (`tools/blender/run.sh tools/blender/brin_export.py`) : reprend
  `brin_kaykit.py`, peint les matières des feuilles en textures (le glTF ne transporte pas les nœuds de Blender),
  retire le studio.
- Planche de poses pour choisir les images figées : `docs/echo/personnage/brin/poses.png`
  (`tools/blender/brin_poses.py`).

## Une pose par action

Code : `Scripts/echo2/Animation.ts` (choix, testable), `Scripts/echo2/Hero.ts` (chargement, fondus, couches).

| Action | Animation | Complément du jeu |
| --- | --- | --- |
| Repos / marche / course | `Unarmed_Idle`, `Walking_A`, `Running_A` | cadence selon la vitesse ; léger penché en course |
| Freinage (demi-tour) | `Dodge_Backward` figé | |
| Accroupi | `PickUp` figé, penché | |
| Saut | `Jump_Start` puis `Jump_Idle` ; réception `Jump_Land` (à l'arrêt) | étirement en l'air, écrasement à la réception |
| Plané | `Jump_Idle` (pose de chute, symétrique) | **la feuille quitte la tête pour les mains** : soulevée, à plat, ses côtés retombent en parachute jusqu'aux joues, et chaque main (bras orientés par le jeu) en tient un bord (`Leaf.ts`) |
| Rebord | `Cheer` figé | bras levés |
| Mur | `Blocking` | |
| Saut en longueur | `Dodge_Forward` figé | penché vers l'avant |
| Saltos | `PickUp` figé (en boule) | rotation complète du corps (arrière / latérale) |
| Attaque plongeante | `Jump_Idle` puis `PickUp` figé ; impact `Jump_Land` figé | toupie pendant la suspension |
| Plongeon, glissade | `Dodge_Forward` figé | corps couché vers l'avant |
| Frappe | `Unarmed_Melee_Attack_Punch_A` au sol, `…_Kick` en l'air | jouée par-dessus la pose (0,35 s), arc lumineux |

**Cape** (`Scripts/echo2/Cape.ts`) : la plaque rigide du modèle devient une cape en mouvement secondaire. Deux angles
(en arrière, sur le côté) suivent leur cible par un ressort amorti (légèrement rebondissant) : elle pend sous la
pesanteur même quand le torse se penche ou fait un salto, traîne selon la vitesse, se soulève en chute et en plané,
balance à l'opposé des virages, ondule à grande vitesse, ne rentre jamais dans le dos, et se courbe du haut vers le bas.

Tant que le modèle charge (ou s'il manque), la capsule de l'étape 2 reste affichée.

## Limites connues

- Le pack n'a pas de vraie pose accroupie, de plané ni de suspension : ce sont des images figées d'autres clips,
  complétées par le jeu (bras levés, rotations).
- Les bras sont courts (≈ 0,5 unité du modèle, de l'épaule au poignet) et la tête grande (≈ 1 unité) : les mains ne
  peuvent pas monter au-dessus de la tête. En plané, Brin tient donc la feuille bombée en parachute par ses bords, de
  part et d'autre de la tête. Les bras y vont par **cinématique inverse à deux os** (coude plié vers l'extérieur et le
  bas) : la pose d'origine étant asymétrique (épaule gauche plus proche), un bras simplement tendu dépassait du bord à
  gauche. Un test charge le vrai modèle sous Node et vérifie que chaque main est sur son bord, à moins d'un centième.
- La coiffure du modèle est asymétrique (raie sur le côté : les cheveux débordent plus à gauche). La feuille tenue est
  donc centrée sur la tête, et chaque sommet de la feuille qui entrerait dans la tête (approchée par un ellipsoïde
  « carré », recalculé à chaque image car la tête bouge) est repoussé à sa surface : les cheveux ne la percent plus.
- Cette poussée est rendue symétrique : chaque sommet et son jumeau (miroir gauche-droite de la feuille) prennent la plus
  forte des deux poussées, et les sommets de l'axe restent sur l'axe. Sinon le côté gauche (plus de cheveux) était
  plus gonflé que le droit. Un test vérifie que les deux moitiés de la feuille tenue se répondent à 0,005 près.
- Le plané ne part plus de `Cheer` (épaules à 0,25 et −0,17 de l'axe, tête décalée) mais de `Jump_Idle`, la pose
  du pack la plus symétrique adaptée à une chute (mesure des 76 clips : 0,005). Et la feuille ne prend jamais le
  roulis de la tête, ni sur la tête ni en s'ouvrant / se refermant. Le test vérifie aussi épaules, coudes et mains
  en miroir (à 0,02 près).
- De dos en plané, le soleil (placé derrière et à droite de Brin) laissait sa moitié gauche dans l'ombre : tout
  paraissait penché. Le soleil vient maintenant de derrière la caméra, en hauteur (`View.ts`) : vu par le joueur,
  Brin est éclairé pareil des deux côtés, et son ombre part droit devant lui.
- Brin lui-même est rendu symétrique dans Blender (`mirror_half` dans `brin_kaykit.py`) : la moitié gauche de la tête
  et du corps est reflétée sur la droite. La frange tombe en raie au milieu (au lieu d'une raie sur le côté), la
  ceinture est nette avec la boucle au centre et une sacoche sur chaque hanche. L'autre moitié donnait une coiffure en
  bol sans frange et deux sacoches devant.
- Aucune animation du pack n'est symétrique sur tout le corps (mesure des 76 clips : bassin tourné, une jambe en
  avant ; seule la T-pose l'est). En plané, la pose est donc mise en miroir par le jeu (`Mirror.ts`) : chaque os prend
  la moyenne de sa rotation et du reflet de celle de son jumeau (les os du milieu ne gardent que la flexion
  avant-arrière), en fondu. Le test vérifie que chaque sommet de la tête et du corps a son reflet (à 0,03 près).
- 18/11 : la feuille-chapeau a été remontée et élargie (`brin_kaykit.py`) : le sommet des cheveux la perçait.
- 20/11 : **effets** (`Effects.ts`, un seul réservoir de 320 particules, un seul appel de dessin) :
  - poussière : anneau au décollage ; à la réception, d'autant plus large que la chute est forte (rien sous 5 c/s) ;
    grand anneau après l'attaque plongeante ; une bouffée par foulée en pleine course (et serrée en glissade) ;
    gerbe au freinage et au pivot du demi-tour ; bouffée contre le mur au saut au mur ;
  - étincelles dorées pour un éclat, bleutées et plus nombreuses pour un souvenir ;
  - filets de vent aux deux bords de la feuille en plané ;
  - les particules trop proches de la caméra s'effacent (sinon la poussière laissée derrière Brin, rattrapée par la
    caméra, devenait une grosse tache floue) ; tests sous Node (`effects.test.ts`).
- 20/11 : **élan du décollage** : Brin s'écrase 1/20 s puis s'étire, sans retarder le saut (comme Odyssey, la
  réactivité d'abord) ; écrasement et étirement du vrai modèle un peu plus marqués (65 % au lieu de 50 %).
- 20/11 : **locomotion sans patinage** (« actions et animations définitives, les plus propres et réalistes ») :
  - mesuré sur le modèle : à pleine course, l'ancienne cadence faisait avancer les pieds à ~2,9 c/s pour 7,35 c/s
    de vitesse (patinage ≈ 60 %) ; la marche, jusqu'à 4 fois trop lente ;
  - `Gait.ts` : chaque allure est mesurée au chargement (vitesse qui colle le mieux le pied d'appui au sol, par
    moindres carrés ; instant où le pied gauche se pose) ; repos, marche et course mélangés selon la vitesse
    (repos → marche entre 0,1 et 0,45 c/s, marche → course entre 0,9 et 2,3 c/s), marche et course calées sur la
    même phase de pas, avancée selon la distance réellement parcourue ;
  - `FootLock.ts` : pieds verrouillés au sol pendant l'appui (détecté au talon en marchant, à la pointe en
    courant), jambe pliée par cinématique inverse (`IK.ts`, partagé avec les bras du plané), semelle orientée
    comme dans l'animation ; hors de portée, le point d'appui suit la jambe tendue ;
  - mélangeur de la pose de base réécrit (`Hero.ts`) : un poids par animation, fondus linéaires, somme ramenée à 1 ;
  - résultat mesuré : glissement du pied d'appui 15 à 18 % de la vitesse (au lieu de ~35 à 60 %) ; test sous Node ;
  - inclinaison comme Odyssey (`View.ts`) : vers l'intérieur des virages selon l'accélération latérale (20° au plus,
    moitié en l'air), en avant à l'accélération, en arrière au ralentissement ; rotation autour des pieds.
- Pas encore de sons (étape 7).

## Accroupi, rebord et montée (20/11/2026)

Le pack n'a ni marche accroupie, ni suspension, ni montée : ces poses sont construites par-dessus ses clips
(`Scripts/echo2/Poses.ts`), après l'animation, et chaque os retouché est rendu à sa pose animée avant l'image suivante.

- **Accroupi** : repos ou marche (calée sur les pas, sans course), bassin baissé de 0,075 case, buste penché de 18°,
  tête relevée ; les jambes se plient par cinématique inverse pour garder les pieds où l'animation les pose, puis le
  verrouillage des pieds les tient au sol. Avant : une image figée de « ramasser » qui glissait sur le sol.
- **Suspendu** : avec sa grosse tête et ses bras courts (0,37 case), Brin ne peut pas pendre bras tendus ; il regarde
  par-dessus le rebord, mains posées sur le dessus (cinématique inverse), poitrine contre la paroi, jambes qui pendent
  et se balancent. Avant : bras tournés vers le ciel, mains dans le vide.
- **Montée** : les mains restent sur le rebord pendant que le corps monte (la hauteur d'abord, puis l'avancée) et
  rejoint exactement la place où la simulation le pose à la fin. Avant : image figée, puis saut de 1,5 case d'un coup.

Vérifié sous Node (`tests/echo2/hero-model.test.ts`) : bassin baissé et stable, pieds au-dessus du sol ; mains à la
hauteur du rebord et au-delà du bord, tête au-dessus, jambes devant la paroi ; aucun saut de plus de 0,2 case par
image pendant la montée.
