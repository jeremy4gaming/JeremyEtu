import { requiredNode } from '../../shared/meshes.ts';
import { TURN } from '../../shared/math.ts';
import { worldAct } from '../world-sequence.ts';
import { hash } from '../../shared/random.ts';
import { required } from '../../shared/required.ts';
import { DECK_CLEARANCE, deckFloor } from './deck.ts';
import { PROP_MIN_FIT, PROP_TOPS, choice, smallAssets } from './palette.ts';
import type { SceneryBuild } from './types.ts';

// Props of the far rows switch biome before the playfield ("far layers first").
const PROP_LEAD = 12;
const SPACING = 7.2;
const SWAYING_PREFIXES = ['DesertBanner', 'OasisPalm', 'OasisCanopy', 'OasisLantern'];

function propAct(build: SceneryBuild, x: number, index?: number) {
    const { sequence, level } = build;
    return sequence ? sequence.actAt(x, index, PROP_LEAD) : worldAct(level.id, x);
}

function isSwaying(name: string) {
    return name === 'Palm' || SWAYING_PREFIXES.some((prefix) => name.startsWith(prefix));
}

// Tall props under a skyway shrink to clear the deck (returns the fitted size),
// or are left out (returns null).
function fitUnderDeck(build: SceneryBuild, x: number, base: number, size: number, top: number): number | null {
    const deck = deckFloor(build.sequence ?? build.level, x, 1.2 * size, build.heightAt);
    if (deck === null) return size;
    if (!(base + top * size > deck - DECK_CLEARANCE)) return size;
    const fit = (deck - DECK_CLEARANCE - base) / (top * size);
    return fit < PROP_MIN_FIT ? null : size * fit;
}

function addProp(build: SceneryBuild, index: number, x: number) {
    const { heightAt, assets, group, animated } = build;
    const name = choice(propAct(build, x, index), index);
    const family = required(name.split('_')[0], 'prop family');
    const small = smallAssets.has(family);
    let size = (small ? 0.92 : 0.95) * (0.72 + hash(index, 4) * 0.62);
    const base = heightAt(x) - (small ? 0.15 : 0.6);
    const top = small ? undefined : PROP_TOPS[family];
    if (top !== undefined) {
        const fitted = fitUnderDeck(build, x, base, size, top);
        if (fitted === null) return;
        size = fitted;
    }
    const model = requiredNode(assets.scenery, name).clone(true);
    const depth = small ? -4.7 - hash(index, 4) * 2.8 : -8 - hash(index, 4) * 6;
    model.position.set(x, base, depth);
    model.scale.set(size * (0.85 + hash(index, 5) * 0.35), size, size);
    model.rotation.y = hash(index, 6) * TURN;
    if (isSwaying(name)) {
        animated.push(model);
        model.userData['sway'] = 0.015 + hash(index, 8) * 0.025;
        model.userData['phase'] = hash(index, 9) * TURN;
    }
    group.add(model);
}

export function addProps(build: SceneryBuild) {
    const { start, end } = build;
    for (let index = Math.ceil(start / SPACING); index * SPACING < end; index++) {
        const x = index * SPACING + (hash(index, 1) - 0.5) * 2.5;
        if (x < start || x >= end) continue;
        addProp(build, index, x);
    }
}
