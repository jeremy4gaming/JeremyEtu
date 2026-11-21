// Démarrage sans à-coup : rien n'est montré avant que les matières visibles soient compilées.
//   1. moteur graphique prêt (WebGPU) ;
//   2. fichiers chargés (textures, modèles, ciel : suivis par le gestionnaire de chargement de Three.js) et Brin ;
//   3. chemin critique : `compileAsync` de ce que voit la caméra de départ (terrain, végétation, eau, Brin), pour
//      chaque passe de la chaîne d'image (mêmes cibles, mêmes sorties, même contexte d'occlusion) ;
//   4. deux images rendues derrière l'écran de chargement (cartes d'ombre, passes de l'image) ; le jeu démarre ;
//   5. différé : tout le reste de la scène, objet par objet (sans élagage par le champ de vision), une image sur deux,
//      pour ne jamais bloquer une image entière.
// Un changement de préréglage en cours de partie suit 3 puis 5 : l'image reste figée (badge « Préparation de
// l'image… ») le temps de la compilation asynchrone, au lieu de geler la page.
// Découpage « critique puis différé » repris de « warmup.js » de « threejs-conference » d'Anderson Mancini (MIT, voir
// docs/echo/credits.md).

import * as THREE from 'three/webgpu';
import type { SunShadows } from './Shadows.ts';

export interface StartupHooks {
    progress(fraction: number, status?: string): void;
    busy(on: boolean): void;
}

export const NO_HOOKS: StartupHooks = { progress: () => undefined, busy: () => undefined };

export type Phase = 'loading' | 'warming' | 'live' | 'switching';

/** Ce qu'il faut compiler : une chaîne d'image sait précompiler ses passes pour un objet. */
export interface Compiler {
    /** `concurrent` : des images se rendent pendant la compilation (seul l'appel lui-même touche l'état). */
    compile(object?: THREE.Object3D, concurrent?: boolean): Promise<void>;
}

export interface Startup {
    readonly phase: Phase;
    /** Vrai pendant la compilation différée (les images peuvent ralentir : la netteté adaptative l'ignore). */
    readonly compiling: boolean;
    /** Résolue quand le jeu est jouable (avant le dévoilement). */
    readonly ready: Promise<void>;
    /** La caméra est placée (première image de la boucle) : la compilation critique peut viser juste. */
    placed(): void;
    /** Préréglage changé en cours de partie : précompiler avant de montrer. */
    requestSwitch(): void;
    dispose(): void;
}

/**
 * Limites WebGPU à demander : 64 octets par pixel pour les sorties multiples (image, canal émissif…) si la carte les
 * offre, comme « threejs-conference » ; rien sinon (le moteur garde les limites par défaut).
 */
export async function gpuLimits(): Promise<Record<string, number>> {
    const gpu = (globalThis.navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<unknown> } }).gpu;
    if (!gpu) return {};
    try {
        const adapter = (await gpu.requestAdapter({ powerPreference: 'high-performance' })) as {
            limits: { maxColorAttachmentBytesPerSample: number };
        } | null;
        const supported = adapter?.limits.maxColorAttachmentBytesPerSample ?? 0;
        return supported > 32 ? { maxColorAttachmentBytesPerSample: Math.min(64, supported) } : {};
    } catch {
        return {};
    }
}

/** Temps maximal de précompilation lors d'un changement de préréglage en jeu. */
const SWITCH_BUDGET_MS = 2000;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Suit les fichiers chargés par Three.js ; `settled` attend qu'ils le soient tous (et que rien ne reparte). */
function trackFiles(onProgress: (loaded: number, total: number) => void) {
    const manager = THREE.DefaultLoadingManager;
    let loaded = 0;
    let total = 0;
    let touched = performance.now();
    manager.onStart = (_url, done, all) => {
        loaded = done;
        total = all;
        touched = performance.now();
    };
    manager.onProgress = (_url, done, all) => {
        loaded = done;
        total = all;
        touched = performance.now();
        onProgress(done, all);
    };
    manager.onError = () => {
        touched = performance.now();
    };
    return {
        async settled(limitMs: number) {
            const start = performance.now();
            for (;;) {
                const now = performance.now();
                const quiet = now - touched > 450 && loaded >= total;
                // Au moins un fichier vu (ou 2,5 s : niveau sans fichier), puis un temps calme.
                if (quiet && (total > 0 || now - start > 2500)) return;
                if (now - start > limitMs) return;
                await sleep(100);
            }
        },
        dispose() {
            const idle = () => undefined;
            manager.onStart = idle;
            manager.onProgress = idle;
            manager.onError = idle;
        },
    };
}

/** Matière qui lit l'image déjà rendue (eau, verre) : Three r187 tente alors une copie invalide en précompilation. */
function readsBackdrop(material: THREE.Material | THREE.Material[]): boolean {
    const list = Array.isArray(material) ? material : [material];
    return list.some((m) => {
        const n = m as THREE.NodeMaterial & { transmission?: number };
        return (n.backdropNode ?? null) !== null || (n.transmission ?? 0) > 0;
    });
}

/**
 * Compile un objet. `whole` : sans élagage (même hors du champ de vision). Les matières qui lisent l'image (eau,
 * verre) sont cachées le temps de la projection : elles se compilent à leur premier rendu (l'eau, derrière l'écran
 * de chargement). Avec `concurrent`, tout est rétabli dès l'appel (la projection est immédiate) : les images rendues
 * pendant la compilation ne voient rien de changé.
 */
async function compileObject(object: THREE.Object3D, compiler: Compiler, whole: boolean, concurrent: boolean) {
    const culled: THREE.Object3D[] = [];
    const hidden: THREE.Object3D[] = [];
    object.traverse((o) => {
        if (whole && o.frustumCulled) {
            o.frustumCulled = false;
            culled.push(o);
        }
        if (o.visible && o instanceof THREE.Mesh && readsBackdrop(o.material as THREE.Material)) {
            o.visible = false;
            hidden.push(o);
        }
    });
    const restore = () => {
        for (const o of culled) o.frustumCulled = true;
        for (const o of hidden) o.visible = true;
        culled.length = hidden.length = 0;
    };
    const job = compiler.compile(object, concurrent);
    if (concurrent) restore();
    try {
        await job;
    } catch (e) {
        console.warn('Echo v2 : précompilation incomplète', e);
    } finally {
        restore();
    }
}

export function createStartup(
    scene: THREE.Scene,
    gpu: Promise<void>,
    hero: Promise<unknown>,
    compiler: Compiler,
    shadows: SunShadows,
    hooks: StartupHooks
): Startup {
    let phase: Phase = 'loading';
    /** Démarrage fini (avant, le démarrage compile déjà la chaîne choisie). */
    let booted = false;
    let disposed = false;
    let markPlaced: () => void = () => undefined;
    const isPlaced = new Promise<void>((resolve) => (markPlaced = resolve));
    const files = trackFiles((done, all) =>
        hooks.progress(0.1 + 0.6 * (done / Math.max(1, all)), `Chargement de la forêt… ${done} / ${all}`)
    );
    /** Différé : chaque objet de premier niveau à son tour, une image sur deux. */
    let deferredRun = 0;
    let compiling = false;
    const deferred = async () => {
        const run = (deferredRun += 1);
        compiling = true;
        for (const child of [...scene.children]) {
            if (disposed || run !== deferredRun || phase !== 'live') return;
            await nextFrame();
            await compileObject(child, compiler, true, true);
        }
        // Une seconde de répit avant que la netteté adaptative ne juge les images.
        await sleep(1000);
        if (run === deferredRun) compiling = false;
    };
    const ready = (async () => {
        hooks.progress(0.02, 'Préparation du moteur graphique…');
        await gpu;
        hooks.progress(0.1, 'Chargement de la forêt…');
        await files.settled(15000);
        await Promise.race([hero, sleep(8000)]);
        hooks.progress(0.72, 'Préparation des matières…');
        await isPlaced;
        await compileObject(scene, compiler, false, false);
        hooks.progress(0.9, 'Mise en lumière…');
        phase = 'warming';
        await nextFrame();
        await nextFrame();
        await nextFrame();
        phase = 'live';
        booted = true;
        files.dispose();
        void deferred();
    })();
    let switches = 0;
    const waitShadows = async () => {
        // Les nouvelles cascades d'ombre se posent après une mise à jour (Shadows.ts) ; au plus une seconde.
        for (let i = 0; i < 60 && !shadows.settled; i += 1) await nextFrame();
    };
    const switchNow = async () => {
        const mine = (switches += 1);
        phase = 'switching';
        hooks.busy(true);
        await waitShadows();
        // Au plus deux secondes : la compilation asynchrone de Three r187 peut s'étirer sur des dizaines de secondes
        // quand beaucoup de variantes changent (retour d'ultra) ; le reste se compile au rendu, sous le badge.
        await Promise.race([compileObject(scene, compiler, false, true), sleep(SWITCH_BUDGET_MS)]);
        if (mine !== switches || disposed) return;
        // Deux images avec le badge : ce qui n'a pas pu se précompiler (occlusion) se compile là.
        phase = 'warming';
        await nextFrame();
        await nextFrame();
        if (mine !== switches || disposed) return;
        phase = 'live';
        hooks.busy(false);
        void deferred();
    };
    return {
        get phase() {
            return phase;
        },
        get compiling() {
            return compiling;
        },
        ready,
        placed: () => markPlaced(),
        requestSwitch() {
            if (booted) void switchNow();
        },
        dispose() {
            disposed = true;
            files.dispose();
        },
    };
}
