# Niveau 1 — Les jardins suspendus, version 4 (pièces)

Date : 30 octobre 2026. Ce niveau suit le modèle des niveaux du dépôt de référence (`DanielDFY/Hollow-Knight-Imitation`) : des pièces courtes, où quelques éléments se combinent, et un interrupteur qui ouvre une porte et arme un piège. Il est en version grise : le tracé, les ennemis, les pièges et la récompense sont en place et testés ; la direction artistique et la musique sont celles de l'ancienne version.

## Cible et résultat

- Longueur : **350 m**, huit pièces.
- Robot de référence : finit en **63 s**, sans mort.
- Durée humaine estimée : **1 min 30 à 2 min** pour un parcours sans mort. C'est en dessous de la cible de 2 à 4 minutes : il faudra ajouter des pièces ou des détours si vous voulez tenir cette durée.
- Médailles provisoires : or 120 s, argent 160 s, bronze 220 s. À recaler après des essais réels.

## Pièces

| Pièce | Position | Éléments combinés |
| --- | --- | --- |
| 1 · Antichambre | 0 – 45 m | Vide de 3 m, un Ronceur, des éclats qui montrent le saut |
| 2 · Passerelle | 45 – 79 m | Vide de 6 m, deux Ronceurs, une Ronce qui charge (mise en garde à annoncer) |
| 3 · Puits | 79 – 104 m | Deux rebords qui montent, un souvenir au sommet, une luciole |
| 4 · Halle | 104 – 154 m | Une Carapace (coup lourd), un Tireur, des épines, un cœur, un vide de 4 m |
| 5 · Porte | 154 – 210 m | Une lanterne frappée ouvre la porte ; trois épines s'arment derrière, un souvenir au bout |
| 6 · Pont | 210 – 270 m | Deux rebords qui oscillent au-dessus d'un vide de 6 m, quatre planches friables, une cage, un cœur, un Tireur |
| 7 · Arène | 270 – 350 m | Le Gardien-racine dans une arène de 22 m ; l'arche après sa chute |

## Mécaniques de cette version

- **Interrupteur frappé** (`switches`) : une frappe qui le touche l'allume, une seule fois.
- **Porte à interrupteur** (`gates` avec `switch`) : elle s'ouvre quand l'interrupteur est allumé.
- **Piège armé** (`hazards` avec `when`) : une épine n'est dangereuse qu'une fois son interrupteur allumé. Une seule frappe ouvre la porte et arme ses pièges.
- **Salle verrouillée par ennemis** (`gates` avec `foes`) : reste disponible pour d'autres niveaux.

## Éléments

- **Ennemis** : 13 combat (Ronceurs, Carapace, Tireurs, Lucioles, une Ronce qui charge), une cage, un feu follet, le Gardien-racine.
- **Dangers** : 5 épines dont 3 armées par la porte, 4 planches friables.
- **Souvenirs** : 3 (puits, derrière la porte, pont).
- **Cœurs** : 4 (halle, pont, arène).
- **Lettres SILE** : 4, sur la route.
- **Jalons** : 8.

## Ce qui n'est pas encore fait

- **Mort qui coûte** : la mort ne retire que 150 points de score.
- **Raccourci** vers le début.
- **Durée** : 350 m est court pour la cible de 2 à 4 minutes.
- **Art et musique** : inchangés.
- **Marées, Orage et l'histoire** : pas encore refaits sur ce modèle.

## Validation

- `npm run test:echo` : 123 tests réussis. Typage et lint passent.
- Robot de référence : 63 s, 0 mort, boss vaincu.
