// GAME-016 — Journey level seed files: schema validation (levels live in the server database at runtime).
// The schema mirrors `JourneyLevelSchema.Validate` in the server `Contracts/JourneyLevel.cs`; keep both in sync.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';

const serverDirectory = new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/', import.meta.url);
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const COLOR_FIELDS = ['skyTop', 'skyBottom', 'distantColor', 'midColor', 'groundColor', 'accentColor'];

interface LevelPoint {
    x?: unknown;
    y?: unknown;
}
interface LevelDoc {
    id: string;
    difficulty: number;
    length: number;
    terrain: LevelPoint[];
    pickups?: LevelPoint[];
    [field: string]: unknown;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const nonBlank = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

/** Returns the list of schema violations; empty means valid. */
export function validateLevel(document: unknown, fileId: string) {
    if (document === null || typeof document !== 'object' || Array.isArray(document))
        return ['document is not an object'];
    const level = document as LevelDoc;
    const lengthValid = finite(level.length) && level.length > 0;
    return [
        ...identityErrors(level, fileId),
        ...textErrors(level),
        ...colourErrors(level),
        ...scalarErrors(level, lengthValid),
        ...terrainErrors(level),
        ...pickupErrors(level, lengthValid),
    ];
}

function identityErrors(level: LevelDoc, fileId: string) {
    if (typeof level.id !== 'string' || level.id.length > 64 || !ID_PATTERN.test(level.id))
        return [`id '${level.id}' is not a lower-case slug of at most 64 characters`];
    if (level.id !== fileId) return [`id '${level.id}' does not match file name '${fileId}.json'`];
    return [];
}

function textErrors(level: LevelDoc) {
    const errors: string[] = [];
    if (!nonBlank(level['name'])) errors.push('name is required');
    if (!nonBlank(level['biome'])) errors.push('biome is required');
    if (level['subtitle'] !== undefined && level['subtitle'] !== null && typeof level['subtitle'] !== 'string') {
        errors.push('subtitle must be a string when present');
    }
    return errors;
}

function colourErrors(level: LevelDoc) {
    const errors: string[] = [];
    for (const field of COLOR_FIELDS) {
        if (typeof level[field] !== 'string' || !COLOR_PATTERN.test(level[field])) {
            errors.push(`${field} must be a #rrggbb colour (got '${String(level[field])}')`);
        }
    }
    return errors;
}

function scalarErrors(level: LevelDoc, lengthValid: boolean) {
    const errors: string[] = [];
    if (!Number.isInteger(level.difficulty) || level.difficulty < 1) {
        errors.push(`difficulty must be an integer >= 1 (got ${level.difficulty})`);
    }
    if (!lengthValid) errors.push(`length must be a finite number > 0 (got ${level.length})`);
    return errors;
}

function terrainErrors(level: LevelDoc) {
    if (!Array.isArray(level.terrain) || level.terrain.length < 2) return ['terrain requires at least 2 points'];
    const errors: string[] = [];
    level.terrain.forEach((point: LevelPoint, i: number) => {
        if (!point || !finite(point.x) || !finite(point.y)) {
            errors.push(`terrain[${i}] must have finite x and y`);
            return;
        }
        const previous = level.terrain[i - 1];
        if (previous && finite(previous.x) && point.x <= previous.x) {
            errors.push(
                `terrain[${i}].x (${point.x}) must be strictly greater than terrain[${i - 1}].x (${previous.x})`
            );
        }
    });
    return errors;
}

function pickupErrors(level: LevelDoc, lengthValid: boolean) {
    if (!Array.isArray(level.pickups)) return ['pickups array is required (may be empty)'];
    const errors: string[] = [];
    level.pickups.forEach((pickup: LevelPoint, i: number) => {
        if (!pickup || !finite(pickup.x) || !finite(pickup.y)) errors.push(`pickups[${i}] must have finite x and y`);
        else if (lengthValid && (pickup.x < 0 || pickup.x > level.length)) {
            errors.push(`pickups[${i}].x (${pickup.x}) must be within [0, ${level.length}]`);
        }
    });
    return errors;
}

/** Same stable order as the server list endpoint: difficulty, then id (ordinal). */
export function compareLevels(a: LevelDoc, b: LevelDoc) {
    if (a.difficulty !== b.difficulty) return a.difficulty - b.difficulty;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function levelFileNames(directory: URL) {
    return (await readdir(directory)).filter((name) => name.endsWith('.json')).sort();
}

async function readLevel(directory: URL, fileName: string): Promise<LevelDoc> {
    return JSON.parse(await readFile(new URL(fileName, directory), 'utf8'));
}

const serverFiles = await levelFileNames(serverDirectory);

void test('at least one seed level exists', () => {
    assert.ok(serverFiles.length > 0, 'no server levels');
});

for (const fileName of serverFiles) {
    void test(`server ${fileName}: valid per level schema`, async () => {
        const errors = validateLevel(await readLevel(serverDirectory, fileName), fileName.slice(0, -'.json'.length));
        assert.deepEqual(errors, [], `${fileName}:\n  ${errors.join('\n  ')}`);
    });
}

void test('level ids are unique across files', async () => {
    const levels = await Promise.all(serverFiles.map((name) => readLevel(serverDirectory, name)));
    assert.equal(new Set(levels.map((level) => level.id)).size, levels.length);
});

void test('validator rejects malformed levels (guards against a vacuous schema)', async () => {
    const base = await readLevel(serverDirectory, required(serverFiles[0], 'serverFiles[0]'));
    const id = base.id;
    const mutate = (change: (level: LevelDoc) => void) => {
        const copy = structuredClone(base);
        change(copy);
        return validateLevel(copy, id);
    };
    assert.deepEqual(validateLevel(base, id), []);
    const cases = {
        'null document': validateLevel(null, id),
        'id mismatch': mutate((l) => {
            l.id = 'other-level';
        }),
        'id not slug': validateLevel({ ...base, id: 'Bad_ID' }, 'Bad_ID'),
        'missing name': mutate((l) => {
            delete l['name'];
        }),
        'blank biome': mutate((l) => {
            l['biome'] = '  ';
        }),
        'short colour': mutate((l) => {
            l['skyTop'] = '#fff';
        }),
        'colour with alpha': mutate((l) => {
            l['accentColor'] = '#ffffff00';
        }),
        'colour trailing newline': mutate((l) => {
            l['midColor'] = '#ffffff\n';
        }),
        'difficulty zero': mutate((l) => {
            l.difficulty = 0;
        }),
        'difficulty fractional': mutate((l) => {
            l.difficulty = 1.5;
        }),
        'length zero': mutate((l) => {
            l.length = 0;
        }),
        'length string': mutate((l) => {
            Object.assign(l, { length: '200' });
        }),
        'terrain single point': mutate((l) => {
            l.terrain = [{ x: 0, y: 0 }];
        }),
        'terrain duplicate x': mutate((l) => {
            required(l.terrain[1], 'terrain[1]').x = required(l.terrain[0], 'terrain[0]').x;
        }),
        'terrain decreasing x': mutate((l) => {
            l.terrain.push({ x: -5, y: 0 });
        }),
        'terrain non-finite': mutate((l) => {
            required(l.terrain[1], 'terrain[1]').y = null;
        }),
        'pickups missing': mutate((l) => {
            delete l.pickups;
        }),
        'pickup beyond length': mutate((l) => {
            l.pickups?.push({ x: l.length + 0.01, y: 1 });
        }),
        'pickup negative x': mutate((l) => {
            l.pickups?.push({ x: -1, y: 1 });
        }),
    };
    for (const [name, errors] of Object.entries(cases)) assert.ok(errors.length > 0, `${name} should be rejected`);
    assert.deepEqual(
        mutate((l) => {
            l.pickups = [];
        }),
        [],
        'empty pickups are allowed'
    );
    assert.deepEqual(
        mutate((l) => {
            delete l['subtitle'];
        }),
        [],
        'subtitle is optional'
    );
});
