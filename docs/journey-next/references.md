# Recherche — références vérifiées et transposition originale

Consultation : **2 octobre 2026**. Les liens ci-dessous sont des références de conception, **pas des ressources à importer**. Aucun personnage, image, texture, modèle, musique ou niveau Ubisoft n'est distribué dans les maquettes.

## Sources

| Source | Nature / date | Ce qu'elle permet d'établir |
| --- | --- | --- |
| [Ubisoft — Rayman Legends Retold](https://www.ubisoft.com/en-us/games/rayman-legends-retold) | Présentation officielle, consultée le 02/10/2026 | Le titre est annoncé ; sortie affichée **3 décembre 2026**. Nouveaux visuels, récit retravaillé, nouvelle région et niveaux musicaux. Les captures officielles montrent une présentation 3D plus volumétrique. |
| [Ubisoft News — Accessibility Spotlight](https://news.ubisoft.com/en-us/article/1EDh3olZPQOlu31obBGdP1/rayman-legends-retold-accessibility-spotlight) | Entretien officiel avec Andrea Scambia, 22/09/2026 | Lisibilité des interactions dans la 3D, contrastes/surlignages, volumes indépendants, configurations de commandes, sous-titres, absence d'information indispensable transmise seulement par le son. Les niveaux musicaux associent rythme fixe et progression continue. |
| [Designing Sound — François Dumas](https://designingsound.org/2017/12/06/rayman-fun-sound-music-an-interview-with-francois-dumas/) | Entretien avec le lead sound designer, 06/12/2017 | Les designers utilisaient une grille comparable à une partition pour synchroniser le niveau ; SFX et musique partagent gamme et subdivisions. Les silences et respirations rendent les événements plus expressifs. |
| [Game Developer — The Musical Box #27](https://www.gamedeveloper.com/audio/the-musical-box-27-game-music-level-design) | Analyse de Marcelo Martins, 09/03/2015 | Dans les niveaux musicaux de Legends, la disposition des obstacles/collectibles est construite autour de la musique, avec progression rapide maîtrisée. C'est une analyse externe, pas une spécification technique Ubisoft. |
| [Game Developer — Secrets Design in Rayman Legends](https://www.gamedeveloper.com/design/secrets-design-in-rayman-legends) | Analyse de Stanislav Costiuc, 20/04/2016 | Apprentissage progressif des indices de secrets, voies alternatives, éclairage/mouvement comme indices, représentation des collectibles selon leur ordre dans le niveau pour aider à localiser un manque. |
| [Polygon — Rayman Legends review](https://www.polygon.com/2013/8/26/4658960/rayman-legends-review-eye-of-the-tiger/) | Test de Danielle Riendeau, 26/08/2013 | Fluidité, variété des enchaînements, animation expressive, décors lisibles ; les pics de difficulté sans checkpoints peuvent dégrader le plaisir. |
| [Ubisoft — Musical Dev Diary](https://www.youtube.com/watch?v=G4sEi1-e090) | Journal de développement officiel | Référence vidéo complémentaire sur l'intention musicale. Pas d'extraction de piste, animation ou géométrie. |

### Limites de la recherche

Retold n'est **pas encore sorti** à la date de consultation : ne pas présenter ses qualités de contrôle ou ses performances comme des faits testés. Les annonces/captures officielles servent à étudier profondeur, lumière, finition et accessibilité. Des captures de Legends et une capture officielle Retold ont été examinées hors du dépôt : elles ne sont pas des assets du projet. Après la demande utilisateur, des vidéos ont aussi été ouvertes dans le navigateur et des images clés réellement examinées ; voir [video-study.md](video-study.md) pour les séquences et les limites de lecture. Aucun jeu Rayman n'a été exécuté. Les constantes de saut proposées pour Échos sont nos hypothèses à tester, pas des chiffres attribués à Rayman.

## Principes → décisions Journey Next

| Principe étudié | Solution originale pour **Échos** | Support visuel |
| --- | --- | --- |
| Déplacements fluides et sauts précis | Course, saut variable, frappe, plané, rebond au mur et attaque plongeante ; buffer/coyote time à tester. Silhouette et animations propres au messager-graine **Sile**. Pas d'élan/dash. | Desktop ZQSD/F/clic gauche remappables ; joystick mobile ; enchaînement animé, pas une simulation de collision finalisée. |
| Animation expressive | Petite compression avant saut, étirement à l'envol, membres reliés, capuche-feuille et sac-lanterne décalés, réception amortie. | Personnage Three.js articulé ; poses scénarisées interactives. |
| Profondeur modernisée sans ambiguïté | Gameplay sur un plan XY, volume 3D décoratif ; surfaces jade claires, dessous minéraux sombres, dangers corail anguleux, éclats ambrés. | Trois palettes, plusieurs couches de brume et de silhouettes. |
| Collectibles et secrets signifiants | Éclats en arcs montrant la trajectoire ; trois graines-souvenirs affichées dans l'ordre spatial ; voie haute signalée par une clochette végétale. | Maquette desktop annotable et bilan. |
| Niveau conçu comme une partition | Ennemis à frapper, sauts, planés et obstacles auront des temps en beats ; progression continue uniquement pour les trois parcours musicaux. L'histoire reste exploratoire. | Frise avec frappes, plateformes résonantes et trois esquisses originales à 96 / 112 / 128 BPM. |
| Respiration et rythme | Introduction sûre → répétition → variation → respiration → finale. Pas d'accumulation d'effets ou de demandes simultanées. | Frises de phrases et segments infinis, trois plans de narration. |
| Échec sans friction inutile | Checkpoints sur frontières de phrases, réessai rapide ; le score musical récompense, il ne doit pas interdire le saut hors tempo. | Pause et fin de niveau navigables. |
| Standards d'accessibilité | Contraste renforcé, réduction des mouvements, rythme visible même sans audio, contrôles tactiles ≥ 56 px et volumes indépendants. | Réglages actifs et formats portrait/paysage. |

## Frontière de propriété intellectuelle

- À conserver : **principes généraux** de rythme, lisibilité, apprentissage et qualité du mouvement.
- À ne pas reprendre : héros sans membres reliés, Lums/Teensies, costumes, décors culinaires/châteaux reconnaissables, musiques reprises, disposition de Castle Rock ou autres niveaux, textures/captures promotionnelles.
- À créer : Sile (graine de céramique articulée), îles de basalte végétal, roseaux-instruments, portes-résonateurs, mélodies et partitions de Journey Next.
- Réutilisations internes : routage Blazor, navigation MudBlazor, fontes du site, dépendance Three.js et conventions de tests. Aucun import du runtime Horizons.

Voir [design.md](design.md) pour la direction retenue et [roadmap.md](roadmap.md) pour la traduction en systèmes jouables.
