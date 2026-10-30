# Level design — jardins

**Task**: refaire le tracé de `gardens()` (Levels.js) : moins de plateaux plats en blocs, vides variés, crescendo, pas de zone morte.

**Changes**
- Sol en `track()` : suites de morceaux [largeur, hauteur] (marches ≤ 0,35 m) → ~50 petites marches, plateaux de 3 à 11 m ; 12 vides de 1,8 à 8 m (au lieu de vides réguliers de 3 m).
- 5 actes : Fougères, Canopée & vallée, Fourré profond, Poursuite (248–336, pente → vides → paroi → toboggan), Canyon & arche.
- `guide()` : traînées de Lums qui suivent le relief et arquent au-dessus de chaque vide (respirations nues volontaires).
- Ennemis, épines, jalons repositionnés pour le bot (aucune mort, 80 s) ; Carapaces ≥ 8 m avant un vide ; thématique conservée (pont qui chante, feuilles, jets, ressorts, canons, paroi, grille, boss, poursuite).
- Retiré : `splitLong`, deux Lucioles redondantes.

**Files modified**: `wwwroot/js/echo/game/Levels.js` (gardens uniquement), `tests/journey-next-game.test.mjs`, `docs/journey-next/gallery.md`.

**Dependencies**: Simulation.js (momentum, poursuite) lu seulement ; non modifié.

**Tests performed**: `npm run test:journey-next` (155 OK), `oxlint` OK, bot de test : fini en ~80 s, 0 mort, lettres SILE. Nouveau test « relief roulant, vides variés, carapaces loin des vides ». Test de grille adapté (1 s de marche au lieu de 2, le momentum rend la course plus rapide).

**Potential regressions**: le bot est sensible au placement (plané long après un saut, rebords au-dessus d'un saut) ; toute modif de physique peut nécessiter de recaler ennemis/épines. Pas de vérification visuelle navigateur.

**Remaining work**: relecture visuelle des 5 actes ; tester à la main les vides 5,5 / 8 m en marche vs course ; densité d'ennemis des actes II–III à ajuster à la main.
