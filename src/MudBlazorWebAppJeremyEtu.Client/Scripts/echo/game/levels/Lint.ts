import type { Level, Platform } from '../Simulation.ts';
import { surfaceAt } from './Builders.ts';

// Vérificateur de niveau : refuse ce qu'aucun joueur ne peut franchir et signale ce qui ennuie.
// Une règle `error` rend le niveau injouable ou incohérent ; une règle `warn` signale un défaut de rythme.
export interface LintIssue {
    rule: string;
    severity: 'error' | 'warn';
    x: number;
    message: string;
}

export const LINT_LIMITS = Object.freeze({
    gap: 6.5,
    gapAided: 40,
    // Un saut (3 m) plus un rétablissement au bord (jusqu'à 1,95 m au-dessus des pieds).
    step: 4.2,
    checkpointSpacing: 60,
    flatRun: 14,
    landingSafe: 1.5,
    maxGrade: 0.6,
});

const GROUND_FOES = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
const SOLID_KINDS = new Set(['ground', 'wall', 'pipe', 'glass']);
const issue = (rule: string, severity: LintIssue['severity'], x: number, message: string): LintIssue => ({
    rule,
    severity,
    x,
    message,
});

// Les salles secrètes sont loin à droite du niveau : elles ne comptent pas dans l'analyse du parcours.
const inRoom = (level: Level, x: number) => (level.rooms ?? []).some((room) => x >= room.from - 1 && x <= room.to + 1);
const onRoute = (level: Level) =>
    level.platforms.filter(
        (item) => !(level.rooms ?? []).some((room) => item.x < room.to + 1 && item.x + item.w > room.from - 1)
    );

const grounds = (level: Level) =>
    onRoute(level)
        .filter((item) => item.kind === 'ground')
        .sort((a, b) => a.x - b.x);
// Tout ce qui porte un pied : sol, planche, rebord. Les murs et les toits ne portent pas.
const walkable = (level: Level) =>
    onRoute(level)
        .filter((item) => ['ground', 'plank', 'ledge'].includes(item.kind))
        .sort((a, b) => a.x - b.x);

// Les trous entre les surfaces praticables : [début, fin] des intervalles sans rien dessous.
function holes(platforms: Platform[]): [number, number][] {
    const out: [number, number][] = [];
    let reach = -Infinity;
    for (const item of platforms) {
        if (reach > -Infinity && item.x > reach + 0.01) out.push([reach, item.x]);
        reach = Math.max(reach, item.x + item.w);
    }
    return out;
}

// Quelque chose qui aide à franchir un vide : ressort, courant d'air, liane, eau.
function aidNear(level: Level, from: number, to: number) {
    const near = (x: number, w = 0) => x + w >= from - 8 && x <= to + 2;
    return (
        (level.springs ?? []).some((item) => near(item.x)) ||
        (level.updrafts ?? []).some((item) => near(item.x, item.w)) ||
        (level.ropes ?? []).some((item) => near(item.x)) ||
        (level.waters ?? []).some((item) => near(item.x, item.w))
    );
}

function gapTooWide(level: Level): LintIssue[] {
    return holes(walkable(level)).flatMap(([from, to]) => {
        const limit = aidNear(level, from, to) ? LINT_LIMITS.gapAided : LINT_LIMITS.gap;
        return to - from > limit
            ? [issue('gap-too-wide', 'error', from, `vide de ${(to - from).toFixed(1)} m (limite ${limit} m)`)]
            : [];
    });
}

function stepTooHigh(level: Level): LintIssue[] {
    const list = grounds(level);
    const out: LintIssue[] = [];
    for (const [index, next] of list.entries()) {
        const previous = list
            .slice(0, index)
            .filter((item) => item.x + item.w <= next.x + 0.01 && next.x - (item.x + item.w) < 1);
        const rise = Math.max(0, ...previous.map((item) => surfaceAt(next, next.x) - surfaceAt(item, item.x + item.w)));
        if (rise <= LINT_LIMITS.step || next.runnable || aidNear(level, next.x - 4, next.x)) continue;
        out.push(issue('step-too-high', 'error', next.x, `marche de ${rise.toFixed(1)} m sans paroi ni ressort`));
    }
    return out;
}

function checkpointSpacing(level: Level): LintIssue[] {
    const xs = [0, ...level.checkpoints.map((item) => item.x), level.length];
    return xs.slice(1).flatMap((x, index) => {
        const from = xs[index] ?? 0;
        return x - from > LINT_LIMITS.checkpointSpacing
            ? [issue('checkpoint-spacing', 'warn', from, `${(x - from).toFixed(0)} m sans jalon`)]
            : [];
    });
}

// Positions qui rompent la monotonie : tout ce que le joueur doit remarquer.
function heightChanges(level: Level): number[] {
    const list = grounds(level);
    return list.flatMap((item, index) => {
        const before = list[index - 1];
        const stepped = !!before && Math.abs(surfaceAt(item, item.x) - surfaceAt(before, before.x + before.w)) > 0.05;
        return [...(stepped ? [item.x] : []), ...(item.rise ? [item.x + item.w / 2] : [])];
    });
}

function features(level: Level): number[] {
    const placed = [
        ...level.hazards,
        ...level.enemies,
        ...(level.springs ?? []),
        ...(level.switches ?? []),
        ...(level.gates ?? []),
        ...(level.ropes ?? []),
        ...level.pickups.filter((item) => item.kind !== 'shard'),
    ].map((item) => item.x);
    // Ce qui change le geste sans changer le sol : un toit bas (on glisse), un rebord ou une planche au-dessus (on
    // monte), l'entrée et la sortie d'une eau (on nage), une zone de vent.
    const overhead = level.platforms
        .filter((item) => item.kind !== 'ground')
        .flatMap((item) => [item.x, item.x + item.w]);
    const zones = [...(level.waters ?? []), ...(level.updrafts ?? [])].flatMap((item) => [item.x, item.x + item.w]);
    const edges = holes(walkable(level)).flat();
    return [...placed, ...overhead, ...zones, ...edges, ...heightChanges(level)]
        .filter((x) => !inRoom(level, x))
        .sort((a, b) => a - b);
}

function flatRun(level: Level): LintIssue[] {
    const marks = [0, ...features(level), level.length];
    return marks.slice(1).flatMap((x, index) => {
        const from = marks[index] ?? 0;
        return x - from > LINT_LIMITS.flatRun
            ? [issue('flat-run', 'warn', from, `${(x - from).toFixed(0)} m sans rien de nouveau`)]
            : [];
    });
}

function foeFloating(level: Level): LintIssue[] {
    return level.enemies
        .filter((foe) => GROUND_FOES.has(foe.kind))
        .filter(
            (foe) =>
                !level.platforms
                    .filter((item) => ['ground', 'plank', 'ledge'].includes(item.kind))
                    .some(
                        (item) =>
                            foe.x >= item.x &&
                            foe.x <= item.x + item.w &&
                            Math.abs(surfaceAt(item, foe.x) - foe.y) < 0.15
                    )
        )
        .map((foe) => issue('foe-floating', 'error', foe.x, `${foe.id} (${foe.kind}) ne repose sur aucun sol`));
}

function hazardOnLanding(level: Level): LintIssue[] {
    const wide = holes(walkable(level)).filter(([from, to]) => to - from > 4);
    return level.hazards.flatMap((hazard) => {
        const gap = wide.find(([, to]) => hazard.x >= to - 0.01 && hazard.x < to + LINT_LIMITS.landingSafe);
        return gap
            ? [issue('hazard-on-landing', 'error', hazard.x, `${hazard.id ?? 'danger'} sur la réception d'un vide`)]
            : [];
    });
}

function pickupInSolid(level: Level): LintIssue[] {
    return level.pickups
        .filter((pickup) =>
            level.platforms.some(
                (item) =>
                    SOLID_KINDS.has(item.kind) &&
                    !item.oneWay &&
                    pickup.x > item.x &&
                    pickup.x < item.x + item.w &&
                    pickup.y > item.y + 0.05 &&
                    pickup.y < surfaceAt(item, pickup.x) - 0.05
            )
        )
        .map((pickup) => issue('pickup-in-solid', 'error', pickup.x, `${pickup.id} est dans la matière`));
}

function duplicates(prefix: string, ids: (string | undefined)[]): LintIssue[] {
    const seen = new Set<string>();
    const out: LintIssue[] = [];
    for (const id of ids) {
        if (id === undefined) continue;
        if (seen.has(id)) out.push(issue('id-unique', 'error', 0, `${prefix} : identifiant ${id} en double`));
        seen.add(id);
    }
    return out;
}

function idUnique(level: Level): LintIssue[] {
    return [
        ...duplicates(
            'plateforme',
            level.platforms.map((item) => item.id)
        ),
        ...duplicates(
            'éclat',
            level.pickups.map((item) => item.id)
        ),
        ...duplicates(
            'ennemi',
            level.enemies.map((item) => item.id)
        ),
        ...duplicates(
            'danger',
            level.hazards.map((item) => item.id)
        ),
        ...duplicates(
            'ressort',
            (level.springs ?? []).map((item) => item.id)
        ),
    ];
}

// Une pente se raccorde à un sol de même hauteur (ou à un vide) : jamais à un mur latéral.
function slopeJoint(level: Level): LintIssue[] {
    const list = grounds(level);
    const out: LintIssue[] = [];
    for (const slope of list.filter((item) => item.rise)) {
        if (Math.abs(slope.rise ?? 0) / slope.w > LINT_LIMITS.maxGrade)
            out.push(issue('slope-grade', 'error', slope.x, `${slope.id} est plus raide que ${LINT_LIMITS.maxGrade}`));
        const edges: [number, number, Platform | undefined][] = [
            [
                slope.x,
                surfaceAt(slope, slope.x),
                list.find((item) => item !== slope && Math.abs(item.x + item.w - slope.x) < 0.1),
            ],
            [
                slope.x + slope.w,
                surfaceAt(slope, slope.x + slope.w),
                list.find((item) => item !== slope && Math.abs(item.x - (slope.x + slope.w)) < 0.1),
            ],
        ];
        for (const [x, height, neighbour] of edges) {
            if (neighbour && Math.abs(surfaceAt(neighbour, x) - height) > 0.05)
                out.push(issue('slope-joint', 'error', x, `${slope.id} ne se raccorde pas à ${neighbour.id}`));
        }
    }
    return out;
}

export function lintLevel(level: Level): LintIssue[] {
    return [
        ...gapTooWide(level),
        ...stepTooHigh(level),
        ...checkpointSpacing(level),
        ...flatRun(level),
        ...foeFloating(level),
        ...hazardOnLanding(level),
        ...pickupInSolid(level),
        ...idUnique(level),
        ...slopeJoint(level),
    ];
}
