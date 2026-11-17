# Étape 1 · Le personnage

Roadmap : [roadmap-v2.md](roadmap-v2.md). Statut : **A · Brin choisi le 17/11. Maquette 3D en cours de retouches.**

## Intention

Cinq mots pour le héros : **vif, curieux, léger, chaleureux, un peu maladroit.**

- Il court beaucoup et saute haut : la silhouette doit se lire en mouvement, de loin, sur un écran de téléphone.
- On doit voir dans quel sens il regarde et ce qu'il fait (course, saut, frappe) rien qu'à sa forme.
- Il plane : un élément de sa tenue ou de son corps doit pouvoir porter ce plané (voile, oreilles, cape…).
- Original : aucune reprise d'un personnage existant (notamment pas de mains ni de pieds flottants détachés du corps).

## Contraintes de lecture

1. **Silhouette** reconnaissable en aplat noir.
2. **Tête grosse** (environ un tiers de la hauteur) pour les expressions, corps court pour la vivacité.
3. **Une couleur signature** qui ressort sur vert, bleu nuit et ocre, les trois ambiances probables des mondes.
4. **Un élément mobile** (écharpe, oreilles, cape, mèche) qui traîne derrière lui et montre la vitesse.

## Les trois propositions

### A · Brin — le pousse-mousse

Un petit être végétal : tête ronde coiffée d'une grande feuille-chapeau, corps fin, longue écharpe de feuilles
qui flotte derrière lui. Il plane en ouvrant sa feuille comme une ombrelle.
Palette : vert mousse, orange brûlé (écharpe), crème, brun écorce.
Planche : `personnage/a-brin.svg`

### B · Mèche — l'enfant-lanterne

Un petit gardien de lumière : corps rond dans une veste matelassée, tête avec une flamme douce en guise de mèche
de cheveux, grosses bottes. La flamme s'étire en courant et s'éclaire quand il plane sous un petit parapluie de toile.
Palette : bleu de nuit, ambre lumineux, rouge brique, beige.
Planche : `personnage/b-meche.svg`

### C · Pirouette — l'acrobate aux longues oreilles

Une petite créature élancée, mi-lièvre mi-lutin, aux très longues oreilles qui servent de voile pour planer,
cape courte et bandeau. La plus « acrobate » des trois.
Palette : corail, sarcelle, ivoire, violet profond.
Planche : `personnage/c-pirouette.svg`

## Comment les voir

Les trois planches et le test de lisibilité sont réunis dans `personnage/index.html`.
Pour l'ouvrir : `python3 -m http.server 5183 --directory docs/echo`, puis http://localhost:5183/personnage/index.html.

Ce sont des planches vectorielles dessinées à la main en SVG : elles servent à juger la silhouette, les proportions
et la palette, pas le rendu final. La génération d'images peintes était prévue, mais le fournisseur d'images a refusé
la clé (« Invalid credential ») ; une fois la clé corrigée, on pourra peindre la proposition retenue.

## Test de lisibilité (héros à taille de jeu, fonds forêt, nuit, ocre)

| | Forêt | Nuit | Ocre |
| --- | --- | --- | --- |
| A · Brin | faible : vert sur vert, seuls l'écharpe et le visage ressortent | bon | bon |
| B · Mèche | bon | faible : la veste bleu nuit disparaît, seuls la flamme et le visage ressortent | bon |
| C · Pirouette | bon | bon | bon (le corail se rapproche de l'ocre) |

Quel que soit le choix, la couleur du corps devra trancher sur tous les mondes : Brin aurait besoin d'une tunique
d'une autre couleur que le vert, Mèche d'une veste plus claire ou d'un liseré lumineux.

## Ce qu'il faut décider

1. **Laquelle** des trois (ou un mélange : par exemple la tête de l'une, la tenue d'une autre).
2. **Ce qui ne va pas** dans celle choisie : proportions, couleurs, âge apparent, détails.

Ensuite : 2 ou 3 tours de retouches, puis la fiche finale (face, profil, trois-quarts, quatre expressions).

## Maquette 3D de Brin (17/11)

Choix : **A · Brin**. Le générateur d'images peintes refusant toujours la clé du fournisseur, la maquette est un
modèle 3D construit par code dans Blender et rendu en Cycles : `src/MudBlazorWebAppJeremyEtu.Client/tools/blender/brin_maquette.py`
(`tools/blender/run.sh tools/blender/brin_maquette.py`, environ 2 min 20 pour les quatre vues sur le M3 Pro).

Rendus (1600 × 1200) dans `personnage/brin/` : `brin-course.png`, `brin-trois-quarts.png`, `brin-face.png`, `brin-profil.png`.

Ce qui a changé par rapport à la planche A :
- tunique de feutre **terre cuite** (et non verte) : il ressort en forêt ;
- yeux ambrés à iris peint et reflet, sourcils en arc, mèches de mousse sous la feuille ;
- feuille-chapeau nervurée et translucide, posée en béret ; écharpe de feutre orange garnie de feuilles d'automne ;
- jambières et bottes d'écorce à radicelles, ceinture et sacoche de cuir, gland, boutons de bois.

Limites honnêtes de cette maquette :
- c'est un rendu « jouet » propre, pas encore le niveau d'un film d'animation : mains en moufles sans doigts, visage simple,
  tunique en cloche rigide, pas de plis de tissu ;
- en vue de face et de trois-quarts, l'écharpe passe derrière le personnage et ne se voit presque pas ;
- la pose de course est encore raide (le vrai travail de pose et d'animation est l'étape 3).

À décider : proportions (tête plus petite ou plus grosse ?), âge apparent, forme de la feuille, couleurs, détails à ajouter ou retirer.

## Version 2 sur base anatomique MPFB (17/11, non validée)

Script : `src/MudBlazorWebAppJeremyEtu.Client/tools/blender/brin_mpfb.py` (extension MPFB installée dans Blender 4.5).
Rendus : `personnage/brin/v2/`.

Mieux que la v1 : vraie anatomie (épaules, cou, mains à cinq doigts), squelette complet prêt pour l'animation,
tunique, revers, jambières et bottes taillés dans le corps (ils suivent les épaules et les bras).

Encore mauvais : visage « étrange » (un visage humain réaliste dont on grossit la tête et les yeux tombe dans la
vallée de l'étrange), yeux encore peu expressifs, feuille-chapeau trop basse sur les yeux, col trop épais.

## Version 3 sur base KayKit (17/11, à valider)

Script : `src/MudBlazorWebAppJeremyEtu.Client/tools/blender/brin_kaykit.py`. Base : le voleur du pack KayKit
Adventurers (Kay Lousberg, CC0, `tools/blender/sources/kaykit/`). Rendus : `personnage/brin/v3/` (repos, course, saut,
victoire, face, profil, dos), poses tirées des animations du pack.

Adaptation :
- texture-palette recolorée case par case (dégradés conservés) : tunique terre cuite, col/cape/revers orange d'automne,
  cheveux brun chocolat, gants et bottes brun foncé, culotte vert mousse ;
- armes retirées ;
- feuille-chapeau accrochée à l'os `head`, collerette de neuf feuilles d'automne accrochée à `chest` : elles suivent
  les animations.
- retouches demandées (17/11) : cheveux courts (les mèches sous la ligne de coupe sont remontées et plaquées sur le
  crâne, pattes conservées car le modèle n'a pas de peau entre joue et oreille), boucles d'oreilles supprimées,
  feuille-chapeau refaite en vraie feuille (contour ovale à pointe, bord ondulé, nervures centrale et latérales,
  côtés qui retombent, pointe relevée au-dessus du front).

Atouts : style de jeu cohérent et propre, squelette et 76 animations prêts (utiles pour l'étape 3).
Limites : silhouette et visage hérités du pack (moins uniques), boucle de ceinture métallique
d'origine, la cape reste une cape et non des feuilles.
