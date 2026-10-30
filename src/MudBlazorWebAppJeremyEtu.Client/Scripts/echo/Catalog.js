// @ts-check
// Échos: original art/game intentions. This catalogue describes mockups, not
// completed levels. It deliberately has no dependency on the Horizons runtime.
export const PALETTES = Object.freeze({
    jardins: Object.freeze({
        sky: '#215367', horizon: '#b8d6a4', stone: '#204b46', moss: '#9bc969',
        leaf: '#377d56', light: '#fff3cc', accent: '#ffd678', danger: '#e77462',
        distant: '#629d8d', ink: '#163b37', label: 'Forêt illustrée · jade & ambre'
    }),
    marees: Object.freeze({
        sky: '#357f94', horizon: '#f6b98c', stone: '#734834', moss: '#bbcd85',
        leaf: '#357b6c', light: '#fff1c9', accent: '#ffc17d', danger: '#e55e56',
        distant: '#80b8a3', ink: '#3b3438', label: 'Cuivre brossé · marée turquoise'
    }),
    orage: Object.freeze({
        sky: '#202d51', horizon: '#6e759d', stone: '#303d5d', moss: '#9bd0c2',
        leaf: '#658eae', light: '#fff0cb', accent: '#ffe4a0', danger: '#ff8d7b',
        distant: '#6f8fa4', ink: '#282942', label: 'Constellations · indigo & verre'
    })
});

export const EXPERIENCES = Object.freeze([
    { id: 'jardins', number: '01', title: 'Les jardins suspendus', short: 'Jardins suspendus', kind: 'musical', theme: 'jardins', bpm: 96, duration: '2 min 30', difficulty: 'Découverte', instrument: 'Cordes pincées & souffle', tag: 'MUSICAL I',
        description: 'Des pas légers, des îles de mousse. Le monde vous apprend à écouter.',
        // Original 8-bar melody in F pentatonic; -1 denotes a rest, not a sample.
        melody: [65, -1, 69, 72, -1, 74, 72, -1, 69, -1, 67, -1, 65, 67, 69, -1, 72, -1, 74, 77, -1, 74, 72, -1, 69, 67, -1, 69, 65, -1, -1, -1],
        roots: [53, 58, 50, 53], tone: 'triangle', pattern: ['frappe', 'éclat', 'saut', 'éclat', 'course', 'plané', 'éclat', 'repos'] },
    { id: 'marees', number: '02', title: 'La fabrique des marées', short: 'Fabrique des marées', kind: 'musical', theme: 'marees', bpm: 112, duration: '3 min', difficulty: 'Enchaînement', instrument: 'Maillets & cuivre doux', tag: 'MUSICAL II',
        description: 'Des roseaux de cuivre font danser les marées. Trouvez votre cadence.',
        melody: [62, 69, -1, 74, 72, -1, 69, 65, 67, -1, 69, 74, -1, 72, 69, -1, 65, 69, 72, -1, 74, 77, -1, 74, 72, 69, -1, 67, 65, -1, 62, -1],
        roots: [50, 55, 57, 50], tone: 'sine', pattern: ['saut', 'frappe', 'course', 'éclat', 'saut', 'plané', 'frappe', 'repos'] },
    { id: 'orage', number: '03', title: 'La constellation d’orage', short: 'Constellation d’orage', kind: 'musical', theme: 'orage', bpm: 128, duration: '3 min 15', difficulty: 'Maîtrise', instrument: 'Verre & arpèges', tag: 'MUSICAL III',
        description: 'Au-dessus des nuages, les éclats dessinent une dernière constellation.',
        melody: [69, 76, 79, -1, 81, 79, 76, 74, -1, 72, 76, 79, 83, -1, 81, 79, 76, -1, 74, 72, 69, 72, -1, 76, 79, 81, 83, -1, 81, 76, 69, -1],
        roots: [45, 48, 53, 52], tone: 'sine', pattern: ['frappe', 'éclat', 'saut', 'mur', 'éclat', 'plongeon', 'saut', 'repos'] },
    { id: 'infini', number: '04', title: 'La dérive infinie', short: 'Dérive infinie', kind: 'infini', theme: 'jardins', bpm: 96, duration: 'Sans fin', difficulty: 'Progressive', instrument: 'Boucles adaptatives', tag: 'INFINI',
        description: 'Une nouvelle ligne d’îles à chaque départ. Gardez le souffle, pas la pression.' },
    { id: 'histoire', number: '05', title: 'Le dernier phare', short: 'Le dernier phare', kind: 'histoire', theme: 'jardins', bpm: 96, duration: '3 chapitres', difficulty: 'Exploration', instrument: 'Motifs & silences', tag: 'HISTOIRE',
        description: 'Trois graines de mémoire, une lanterne et un phare qui attend une voix.' }
]);

export const BOARDS = Object.freeze([
    { id: 'menu', number: '01', label: 'Menu principal', short: 'Menu', subtitle: 'L’invitation au voyage',
        title: 'Un monde qui se joue à l’oreille.',
        description: 'Identité, navigation et cinq expériences dans un même archipel. Choisissez une île pour en voir l’intention.',
        notes: [
            ['Identité', 'Échos, une graine de céramique et des instruments de vent. Une silhouette originale, pas un héros emprunté.'],
            ['Hiérarchie', 'Une invitation principale, puis cinq parcours visibles. L’accès à Horizons reste distinct.'],
            ['Interaction', 'Sélectionnez une île, ouvrez sa prévisualisation ou ajustez les volumes et la lisibilité.']
        ] },
    { id: 'desktop', number: '02', label: 'Gameplay desktop', short: 'Desktop', subtitle: 'Lire, anticiper, s’envoler',
        title: 'La prochaine réception, toujours en vue.',
        description: 'Caméra latérale 2,5D, score discret, trajectoire suggérée par les éclats et détour secret au-dessus du chemin.',
        notes: [
            ['Cadrage', 'Sile au tiers gauche. De l’espace devant lui, peu de décor contrasté sur le plan de marche.'],
            ['Mouvement', 'ZQSD pour se déplacer, Espace pour sauter, F pour frapper, Maj pour courir. Maintenir le saut prévisualise le plané ; S l’attaque plongeante.'],
            ['Ennemis & collecte', 'Ronceurs originaux, frappe avec anticipation et réaction visible. Arcs ambrés et voie haute ; ce sont des démonstrations, pas des collisions finalisées.']
        ] },
    { id: 'mobile', number: '03', label: 'Gameplay mobile', short: 'Mobile', subtitle: 'Le même monde, sous les pouces',
        title: 'Petit écran. Grandes respirations.',
        description: 'Comparez portrait et paysage : joystick virtuel, boutons Saut/Frappe, maintien pour planer et bande de contrôle hors de la trajectoire.',
        notes: [
            ['Pouces', 'Joystick de 104 px à gauche, Saut/Frappe à droite. Multitouch et annulations propres ; la pleine inclinaison prévisualise la course.'],
            ['Portrait', 'La caméra garde un aperçu de l’île suivante. Les contrôles occupent une zone réservée en bas.'],
            ['Lisibilité', 'Le rythme reste visible sans son. Contraste et mouvement réduit sont réglables immédiatement.']
        ] },
    { id: 'musical', number: '04', label: 'Niveau musical', short: 'Musical', subtitle: 'Le niveau devient une partition',
        title: 'Chaque île a sa mesure.',
        description: 'Trois directions visuelles et trois esquisses musicales originales. La frise et les résonateurs suivent la même horloge.',
        notes: [
            ['Partition', 'Frapper les ennemis, sauter et planer font partie de la partition, comme les actions étudiées dans Legends. Pas d’élan ni de dash.'],
            ['Synchronisation', 'Son activé : l’horloge Web Audio pilote les battements. En silence, le rythme visuel reste autonome.'],
            ['Originalité', 'Mélodies et synthèse créées pour cet atelier ; aucun extrait, arrangement ou asset Rayman.']
        ] },
    { id: 'infini', number: '05', label: 'Niveau infini', short: 'Infini', subtitle: 'Varier sans trahir la trajectoire',
        title: 'Une dérive qui garde le souffle.',
        description: 'Prévisualisez un plan de segments seedés et trois paliers de difficulté. Les motifs alternent défi, détour et repos.',
        notes: [
            ['Segments', 'Plans déterministes de quatre phrases. Une seule scène bornée les représente ; pas de course infinie livrée.'],
            ['Progression', 'Début, 2 km, 5 km : davantage de variations, jamais une réception masquée ou un repos supprimé.'],
            ['Combo', 'Le HUD montre une intention de score. Les garanties physiques et l’anti-farming restent à développer.']
        ] },
    { id: 'histoire', number: '06', label: 'Niveau histoire', short: 'Histoire', subtitle: 'Faire parler le paysage',
        title: 'Une petite lumière dans le silence.',
        description: 'Trois plans réversibles pour éprouver la narration visuelle, les sous-titres, la lumière et le réveil du phare.',
        notes: [
            ['Récit', 'Le monde est muet ; une rencontre lui rend un motif ; la lanterne transmet ce motif au dernier phare.'],
            ['Transition', 'Le résonateur et l’éclairage changent avec le chapitre. Aucune cinématique propriétaire réutilisée.'],
            ['Accessibilité', 'Le texte sur plaque sombre accompagne l’image. Rien d’essentiel ne dépend uniquement du son.']
        ] },
    { id: 'bilan', number: '07', label: 'Pause & fin de niveau', short: 'Pause / bilan', subtitle: 'S’arrêter, puis repartir',
        title: 'Le voyage vous attend.',
        description: 'Deux états d’interface à comparer : une pause calme et un bilan clair, avec réglages, réessai et parcours suivant.',
        notes: [
            ['Pause', 'Reprendre revient à la scène ; régler ouvre un vrai dialogue ; le menu ne remplace pas le jeu existant.'],
            ['Bilan', 'Score, précision et souvenirs regroupés. Ce sont des exemples explicitement marqués, pas un résultat réel.'],
            ['Rejouabilité', 'Revoir l’aperçu, explorer une autre île, recommencer. La progression persistante viendra avec le moteur.']
        ] }
]);

export const STORY = Object.freeze([
    { title: 'Le silence', chapter: 'I', line: 'Le vent passait encore. Mais les îles avaient oublié leur chanson.', caption: 'Sile arrive au bord d’un archipel silencieux.', light: 0.22, gate: 0 },
    { title: 'La rencontre', chapter: 'II', line: 'Dans un roseau de cuivre, une petite note attendait quelqu’un.', caption: 'La lanterne recueille le premier motif.', light: 0.58, gate: 0.35 },
    { title: 'Le réveil', chapter: 'III', line: 'Il n’a pas fallu chanter plus fort. Il a suffi de répondre.', caption: 'Le phare résonne. Une ligne de lumière relie les îles.', light: 1, gate: 1 }
]);

/** @param {string} id */
export function getBoard(id) {
    return BOARDS.find(board => board.id === id) ?? BOARDS[0];
}

/** @param {string} id */
export function getExperience(id) {
    return EXPERIENCES.find(experience => experience.id === id) ?? EXPERIENCES[0];
}

// Visual plans only. Reachability must be checked against the FUTURE simulation;
// these numbers are not collision or difficulty guarantees for a finished game.
export function planSegments(seed = 20261002, difficulty = 0) {
    let state = (Number(seed) >>> 0) || 1;
    const tier = Math.min(2, Math.max(0, Math.trunc(Number(difficulty) || 0)));
    const random = () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
    const patterns = ['Rebond', 'Arcs d’éclats', 'Détour haut', 'Roseaux'];
    return Array.from({ length: 4 }, (_, index) => ({
        id: index, label: index === 0 ? 'Souffle' : index === 3 ? 'Repos' : patterns[Math.floor(random() * (tier + 2))],
        beats: 8, height: index === 0 || index === 3 ? 0 : 0.4 + random() * (0.6 + tier * 0.6),
        gap: index === 0 || index === 3 ? 1.4 : 1.8 + random() * (0.6 + tier * 0.55),
        hazards: index === 0 || index === 3 ? 0 : tier, tier
    }));
}
