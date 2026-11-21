// Moteur audio d'Echo v2 (Web Audio API). Un seul AudioContext, créé au premier geste du joueur (règle des
// navigateurs) ; les fichiers sont téléchargés dès le lancement, puis décodés une fois le contexte créé.
//
// Graphe :  voix des effets ─→ effets ─→ pause ─┬──────→ général ─→ premier plan ─→ compresseur ─→ limiteur ─→ écrêteur
//                                                │                                     doux de secours ─→ mono? ─→ sortie
//           voix et lits d'ambiance ─→ ambiance ─→ esquive ─→ colle ─→ pause ─┤ (la réverbération rejoint le général)
//           interface ─→ interface ─────────────────────────────────┤
//           musique (à venir) ─→ musique ───────────────────────────┘
//           effets et ambiance ─→ envois ─→ réverbération (réponse générée, une seule convolution)
//
// Voix : une réserve fixe de chaînes (filtre de l'air → volume → panoramique HRTF) réutilisées ; seule la source
// (AudioBufferSourceNode, à usage unique par la norme) est créée à chaque son. Polyphonie, priorités, écart minimal,
// prises sans répétition et variations : SoundRules.ts. Rien n'est alloué dans la mise à jour par image.
//
// Lisibilité : l'ambiance passe par un compresseur doux (« colle ») qui tient la pluie et la cascade sous les sons de
// jeu, et s'efface sous les sons importants (plus profondément sous la pluie : setDuckScale). Le limiteur (seuil
// -3 dBFS, attaque immédiate) est suivi d'un écrêteur doux qui ne laisse jamais passer plus de 0,99 : aucune saturation.
//
// Premier plan (idée reprise de « threejs-conference » d'Anderson Mancini et Sunag, MIT, © 2026 : couper le son quand
// la fenêtre perd la main et le relancer au retour s'il jouait) : onglet caché, fondu puis contexte suspendu ; retour,
// contexte relancé puis fondu d'entrée (pas de claquement) ; fenêtre inactive, fondu à zéro si l'option le demande ;
// contexte interrompu par le système (mise en veille, appel), relancé au retour ou au prochain son.

import { buildGraph, pickFormat, type AudioGraph } from './AudioGraph.ts';
import { sliderGain, type AudioOptions } from './AudioSettings.ts';
import { soundFiles, SOUNDS, SOUND_IDS, type SoundDef, type SoundId } from './SoundBank.ts';
import {
    airCutoff,
    allocate,
    createSlots,
    dbToGain,
    farFade,
    jitter,
    pickVariant,
    roll,
    semitonesToRate,
    type Dice,
    type VoiceSlot,
} from './SoundRules.ts';

interface Voice {
    source: AudioBufferSourceNode | null;
    filter: BiquadFilterNode;
    gain: GainNode;
    panner: PannerNode | null;
}

/** Une boucle (lit d'ambiance, souffle du plané, clapot d'une navette) : son volume et sa place suivent le jeu. */
export interface LoopVoice {
    /** Volume (avant celui du bus), position, coupure du filtre (Hz) et vitesse de lecture. */
    set(gain: number, x: number, y: number, z: number, cutoff: number, rate?: number): void;
}

export interface AudioStats {
    state: string;
    loaded: number;
    failed: number;
    played: number;
    dropped: number;
    active: number;
    format: string;
}

export interface AudioEngine {
    /** Contexte créé et sons décodés. */
    readonly ready: boolean;
    /** Profondeur de l'esquive de l'ambiance (1 : celle de la banque ; plus sous la pluie). */
    setDuckScale(scale: number): void;
    /** À appeler pendant un geste du joueur : crée (ou relance) le contexte. */
    unlock(): void;
    play(id: SoundId, gain: number, semis: number, x: number, y: number, z: number, flat: boolean): void;
    /** Une boucle de ce son (créée une fois les sons décodés ; null avant). */
    loop(id: SoundId, spatial: boolean): LoopVoice | null;
    /** Écoute : position et direction du regard (la caméra). */
    listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void;
    setOptions(o: AudioOptions): void;
    setPaused(on: boolean): void;
    setReverb(send: number): void;
    /** Crête (0 à 1+) en sortie du limiteur, avant l'écrêteur, sur la dernière fenêtre (sonde de mise au point). */
    peak(): number;
    /** Réduction de gain du limiteur en ce moment (dB, ≤ 0). */
    limiting(): number;
    stats(): AudioStats;
    dispose(): void;
}

/** Voix : placées dans l'espace, « dans la tête », interface. */
const [VOICES_SPATIAL, VOICES_FLAT, VOICES_UI] = [28, 10, 4];

export function createAudioEngine(base: string, options: AudioOptions): AudioEngine {
    const format = pickFormat();
    let ctx: AudioContext | null = null;
    let disposed = false;
    let ready = false;
    let paused = false;
    let opts = options;
    const raw = new Map<string, Promise<ArrayBuffer | null>>();
    const buffers = new Map<SoundId, AudioBuffer[]>();
    const counts = { loaded: 0, failed: 0, played: 0, dropped: 0 };
    const dice: Dice = { seed: 0x5eed };
    const lastVariant = new Map<SoundId, number>();
    const lastPlayed = new Map<SoundId, number>();

    // Téléchargement immédiat (sans contexte) : le décodage attend le premier geste.
    const fetchFile = (name: string) =>
        fetch(`${base}${name}.${format}`)
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .catch(() => null);
    for (const id of SOUND_IDS) for (const name of soundFiles(id)) raw.set(name, fetchFile(name));

    let nodes: AudioGraph | null = null;
    let pools: { spatial: Voice[]; flat: Voice[]; ui: Voice[] } | null = null;
    const slots = { spatial: createSlots(VOICES_SPATIAL), flat: createSlots(VOICES_FLAT), ui: createSlots(VOICES_UI) };
    const loops: LoopVoice[] = [];

    const busNode = (bus: SoundDef['bus']) => {
        const n = nodes!;
        return bus === 'ui' ? n.ui : bus === 'ambience' ? n.ambience : bus === 'music' ? n.music : n.sfx;
    };

    function makeVoice(c: AudioContext, spatial: boolean, to: AudioNode): Voice {
        const filter = c.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 20000;
        const gain = c.createGain();
        filter.connect(gain);
        let panner: PannerNode | null = null;
        if (spatial) {
            panner = c.createPanner();
            panner.panningModel = 'HRTF';
            panner.distanceModel = 'inverse';
            panner.rolloffFactor = 1;
            gain.connect(panner).connect(to);
        } else gain.connect(to);
        return { source: null, filter, gain, panner };
    }

    function applyOptions() {
        if (!ctx || !nodes) return;
        const t = ctx.currentTime;
        nodes.master.gain.setTargetAtTime(opts.mute ? 0 : sliderGain(opts.master), t, 0.03);
        nodes.sfx.gain.setTargetAtTime(sliderGain(opts.effects), t, 0.03);
        nodes.ambience.gain.setTargetAtTime(sliderGain(opts.ambience), t, 0.03);
        nodes.music.gain.setTargetAtTime(sliderGain(opts.music), t, 0.03);
        nodes.ui.gain.setTargetAtTime(sliderGain(opts.ui), t, 0.03);
        nodes.out.channelCount = opts.mono ? 1 : 2;
        nodes.out.channelCountMode = opts.mono ? 'explicit' : 'max';
        applyFocus();
    }

    // ——— Premier plan, mise en veille, reprise ———
    const page = typeof document !== 'undefined' ? document : null;
    let blurred = false;
    let resumeTry = -1e9;
    /** Fondu du premier plan : à zéro onglet caché (ou fenêtre inactive si l'option le veut), sinon à un. */
    function applyFocus() {
        if (!ctx || !nodes) return;
        const silent = (page?.hidden ?? false) || (blurred && !opts.background);
        const g = nodes.focus.gain;
        const t = ctx.currentTime;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.setTargetAtTime(silent ? 0 : 1, t, silent ? 0.03 : 0.15);
    }
    /** Relance le contexte (sans geste : le navigateur l'accepte une fois la page activée), puis fondu d'entrée. */
    function revive() {
        const c = ctx;
        if (!c || disposed || page?.hidden || c.state === 'running' || c.state === 'closed') return;
        resumeTry = performance.now();
        nodes?.focus.gain.setValueAtTime(0, c.currentTime);
        void c
            .resume()
            .then(applyFocus)
            .catch(() => undefined);
    }
    const onVisibility = () => {
        if (!ctx || disposed) return;
        applyFocus();
        if (page?.hidden) {
            const c = ctx;
            // Le fondu d'abord (pas de claquement), puis le contexte s'arrête : plus aucun calcul en arrière-plan.
            setTimeout(() => {
                if (page.hidden && c.state === 'running') void c.suspend();
            }, 160);
        } else revive();
    };
    const onBlur = () => {
        blurred = true;
        applyFocus();
    };
    const onFocus = () => {
        blurred = false;
        revive();
        applyFocus();
    };
    const PAGE_EVENTS = ['visibilitychange', 'resume', 'pageshow'] as const;
    if (page) for (const e of PAGE_EVENTS) page.addEventListener(e, onVisibility);
    globalThis.addEventListener?.('blur', onBlur);
    globalThis.addEventListener?.('focus', onFocus);

    function applyPause() {
        if (!ctx || !nodes) return;
        const t = ctx.currentTime;
        nodes.sfxPause.gain.setTargetAtTime(paused ? 0 : 1, t, 0.05);
        nodes.ambiencePause.gain.setTargetAtTime(paused ? 0.3 : 1, t, 0.12);
    }

    async function decodeAll(c: AudioContext) {
        const jobs = SOUND_IDS.map(async (id) => {
            const list: AudioBuffer[] = [];
            for (const name of soundFiles(id)) {
                const data = await raw.get(name);
                const buffer = data ? await c.decodeAudioData(data).catch(() => null) : null;
                if (buffer) {
                    list.push(buffer);
                    counts.loaded += 1;
                } else {
                    counts.failed += 1;
                    console.warn(`Echo v2 : son absent ou illisible (${name}.${format})`);
                }
            }
            if (list.length) buffers.set(id, list);
        });
        await Promise.all(jobs);
        raw.clear();
        if (!disposed) ready = true;
    }

    function start() {
        const c = new AudioContext({ latencyHint: 'interactive' });
        ctx = c;
        nodes = buildGraph(c);
        pools = {
            spatial: Array.from({ length: VOICES_SPATIAL }, () => makeVoice(c, true, nodes!.sfx)),
            flat: Array.from({ length: VOICES_FLAT }, () => makeVoice(c, false, nodes!.sfx)),
            ui: Array.from({ length: VOICES_UI }, () => makeVoice(c, false, nodes!.ui)),
        };
        applyOptions();
        applyPause();
        void decodeAll(c);
    }

    /** Les voix d'un son : celles de l'interface, les voix « dans la tête », ou les voix placées dans l'espace. */
    const poolOf = (def: SoundDef, flat: boolean): [Voice[], VoiceSlot[]] => {
        const p = pools!;
        if (def.bus === 'ui') return [p.ui, slots.ui];
        return def.spatial && !flat ? [p.spatial, slots.spatial] : [p.flat, slots.flat];
    };

    const listener = { x: 0, y: 0, z: 0 };

    let duckScale = 1;
    /** Ambiance qui s'efface un instant sous un son important (souvenir, gerbe, coup). */
    function duckAmbience(depth: number) {
        if (!ctx || !nodes) return;
        const t = ctx.currentTime;
        const g = nodes.duck.gain;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.setTargetAtTime(1 - Math.min(0.85, depth * duckScale), t, 0.03);
        g.setTargetAtTime(1, t + 0.4, 0.6);
    }

    /** Lance le tampon `buffer` sur la voix n° i (la précédente s'efface en 12 ms si elle jouait encore). */
    function launch(
        voice: Voice,
        slot: VoiceSlot,
        id: SoundId,
        def: SoundDef,
        buffer: AudioBuffer,
        level: number,
        rate: number
    ) {
        const c = ctx!;
        const now = c.currentTime;
        let at = now;
        if (voice.source && slot.ends > now) {
            voice.gain.gain.cancelScheduledValues(now);
            voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
            voice.gain.gain.linearRampToValueAtTime(0, now + 0.012);
            voice.source.stop(now + 0.012);
            at = now + 0.013;
        }
        voice.source?.disconnect();
        const source = c.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(voice.filter);
        voice.gain.gain.setValueAtTime(level, at);
        source.start(at);
        voice.source = source;
        slot.id = id;
        slot.priority = def.priority;
        slot.started = at;
        slot.ends = at + buffer.duration / rate;
    }

    /** Le son peut-il partir : contexte en marche, sons décodés, pas en pause (sauf l'interface), écart minimal. */
    const playable = (def: SoundDef, id: SoundId) => {
        if (!ctx || !ready) return false;
        // Contexte arrêté par le système (veille, appel) alors que la page est là : on le relance (une fois par s).
        if (ctx.state !== 'running') {
            if (performance.now() - resumeTry > 1000) revive();
            return false;
        }
        if (paused && def.bus !== 'ui') return false;
        return ctx.currentTime - (lastPlayed.get(id) ?? -1e9) >= def.gap;
    };

    /** Place la voix (panoramique) et règle l'absorption de l'air selon la distance `d`. */
    function place(voice: Voice, def: SoundDef, d: number, x: number, y: number, z: number) {
        voice.filter.frequency.value = d > 0 ? airCutoff(d) : 20000;
        if (!voice.panner) return;
        voice.panner.refDistance = def.ref;
        voice.panner.positionX.value = x;
        voice.panner.positionY.value = y;
        voice.panner.positionZ.value = z;
    }

    const engine: AudioEngine = {
        get ready() {
            return ready;
        },
        setDuckScale(scale) {
            duckScale = scale;
        },
        unlock() {
            if (disposed) return;
            if (!ctx) start();
            else revive();
        },
        play(id, gain, semis, x, y, z, flat) {
            const def: SoundDef = SOUNDS[id];
            const list = buffers.get(id);
            if (!ctx || !list || !playable(def, id)) return;
            const now = ctx.currentTime;
            const spatial = def.spatial && !flat;
            const d = spatial ? Math.hypot(x - listener.x, y - listener.y, z - listener.z) : 0;
            if (spatial && d >= def.far) return;
            const [voices, slotList] = poolOf(def, flat);
            const i = allocate(slotList, id, def.priority, def.max, now);
            if (i < 0) {
                counts.dropped += 1;
                return;
            }
            const n = pickVariant(list.length, lastVariant.get(id) ?? -1, roll(dice));
            lastVariant.set(id, n);
            lastPlayed.set(id, now);
            const voice = voices[i]!;
            // Le panoramique fait l'atténuation « inverse » ; on y ajoute le fondu avant `far` et l'air.
            const edge = spatial ? farFade(d, def.far) : 1;
            const level = def.gain * gain * dbToGain(jitter(def.spread, roll(dice))) * edge;
            place(voice, def, spatial ? d : 0, x, y, z);
            launch(
                voice,
                slotList[i]!,
                id,
                def,
                list[n]!,
                level,
                semitonesToRate(semis + jitter(def.pitch, roll(dice)))
            );
            counts.played += 1;
            if (def.duck) duckAmbience(def.duck);
        },
        loop(id, spatial) {
            const list = buffers.get(id);
            if (!ctx || !nodes || !list) return null;
            const c = ctx;
            const def: SoundDef = SOUNDS[id];
            const voice = makeVoice(c, spatial, busNode(def.bus));
            // Lits continus : panoramique « equalpower » (moins coûteux, assez précis) ; leur volume selon la distance
            // est calculé par l'appelant (SoundRules.distanceGain), le panoramique n'atténue pas.
            if (voice.panner) {
                voice.panner.panningModel = 'equalpower';
                voice.panner.rolloffFactor = 0;
            }
            voice.gain.gain.value = 0;
            const source = c.createBufferSource();
            source.buffer = list[0]!;
            source.loop = true;
            source.connect(voice.filter);
            // Départ à un endroit au hasard : deux boucles identiques ne battent pas ensemble.
            source.start(c.currentTime + 0.02, roll(dice) * list[0]!.duration);
            voice.source = source;
            const last = { gain: -1, x: NaN, y: NaN, z: NaN, cutoff: -1, rate: 1 };
            const handle: LoopVoice = {
                set(gain, x, y, z, cutoff, rate = 1) {
                    const t = c.currentTime;
                    const level = gain * def.gain;
                    if (Math.abs(level - last.gain) > 0.002) {
                        voice.gain.gain.setTargetAtTime(level, t, 0.12);
                        last.gain = level;
                    }
                    if (Math.abs(cutoff - last.cutoff) > last.cutoff * 0.03) {
                        voice.filter.frequency.setTargetAtTime(cutoff, t, 0.1);
                        last.cutoff = cutoff;
                    }
                    if (Math.abs(rate - last.rate) > 0.005) {
                        source.playbackRate.setTargetAtTime(rate, t, 0.1);
                        last.rate = rate;
                    }
                    const p = voice.panner;
                    if (!p || Math.abs(x - last.x) + Math.abs(y - last.y) + Math.abs(z - last.z) < 0.05) return;
                    const first = Number.isNaN(last.x);
                    p.positionX.setTargetAtTime(x, t, first ? 0 : 0.06);
                    p.positionY.setTargetAtTime(y, t, first ? 0 : 0.06);
                    p.positionZ.setTargetAtTime(z, t, first ? 0 : 0.06);
                    last.x = x;
                    last.y = y;
                    last.z = z;
                },
            };
            loops.push(handle);
            return handle;
        },
        listen(x, y, z, fx, fy, fz) {
            listener.x = x;
            listener.y = y;
            listener.z = z;
            if (!ctx) return;
            const l = ctx.listener;
            if (l.positionX) {
                l.positionX.value = x;
                l.positionY.value = y;
                l.positionZ.value = z;
                l.forwardX.value = fx;
                l.forwardY.value = fy;
                l.forwardZ.value = fz;
                l.upX.value = 0;
                l.upY.value = 1;
                l.upZ.value = 0;
            } else {
                l.setPosition(x, y, z);
                l.setOrientation(fx, fy, fz, 0, 1, 0);
            }
        },
        setOptions(o) {
            opts = o;
            applyOptions();
        },
        setPaused(on) {
            if (paused === on) return;
            paused = on;
            applyPause();
        },
        setReverb(send) {
            if (!ctx || !nodes) return;
            const t = ctx.currentTime;
            nodes.sfxSend.gain.setTargetAtTime(send, t, 0.4);
            nodes.ambienceSend.gain.setTargetAtTime(send * 0.6, t, 0.4);
        },
        peak() {
            if (!nodes) return 0;
            nodes.meter.getFloatTimeDomainData(nodes.probe);
            let top = 0;
            for (let i = 0; i < nodes.probe.length; i += 1) top = Math.max(top, Math.abs(nodes.probe[i]!));
            return top;
        },
        limiting() {
            return nodes ? nodes.limiter.reduction : 0;
        },
        stats() {
            let active = 0;
            const now = ctx?.currentTime ?? 0;
            for (const list of [slots.spatial, slots.flat, slots.ui])
                for (const s of list) if (s.ends > now) active += 1;
            return { state: ctx?.state ?? 'absent', ...counts, active, format };
        },
        dispose() {
            disposed = true;
            ready = false;
            if (page) for (const e of PAGE_EVENTS) page.removeEventListener(e, onVisibility);
            globalThis.removeEventListener?.('blur', onBlur);
            globalThis.removeEventListener?.('focus', onFocus);
            buffers.clear();
            raw.clear();
            loops.length = 0;
            const c = ctx;
            ctx = null;
            nodes = null;
            pools = null;
            if (c) void c.close().catch(() => undefined);
        },
    };
    return engine;
}
