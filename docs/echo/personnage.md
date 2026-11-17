# Étape 1 · Le personnage

Roadmap : [roadmap-v2.md](roadmap-v2.md). Statut : **3 propositions, en attente de votre choix.**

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
