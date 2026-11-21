// Graphe audio d'Echo v2 (Web Audio) : bus, esquive et colle de l'ambiance, réverbération de sous-bois générée,
// compresseur, limiteur et écrêteur doux de secours, sonde de crête. Construit une fois par AudioEngine.ts (voir le
// schéma en tête de ce fichier).

/** Opus (Ogg) si le navigateur le décode, sinon AAC (Safari ancien). */
export function pickFormat(): 'ogg' | 'm4a' {
    const probe = typeof document !== 'undefined' ? document.createElement('audio') : null;
    return probe?.canPlayType('audio/ogg; codecs="opus"') ? 'ogg' : 'm4a';
}

/** Courbe de l'écrêteur doux : droit jusqu'à 0,85, puis s'arrondit vers 0,99 (jamais au-delà). */
function softClipCurve(n = 2049): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
        const x = (i / (n - 1)) * 2 - 1;
        const a = Math.abs(x);
        const y = a <= 0.85 ? a : 0.85 + 0.14 * Math.tanh((a - 0.85) / 0.14);
        curve[i] = Math.sign(x) * y;
    }
    return curve;
}

/** Réponse de salle générée : sous-bois (queue courte, aigus qui s'éteignent vite), stéréo décorrélée. */
function forestImpulse(ctx: BaseAudioContext, seconds = 2.2): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const ir = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch += 1) {
        const data = ir.getChannelData(ch);
        let seed = 12345 + ch * 777;
        let low = 0;
        for (let i = 0; i < length; i += 1) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const noise = seed / 2147483648 - 1;
            const t = i / rate;
            // Le filtre se ferme avec le temps : la queue s'assombrit (feuillage, sol meuble).
            const k = 0.85 - 0.75 * Math.min(1, t / seconds);
            low += (noise - low) * k;
            const early = t < 0.08 ? 0.6 * (1 - t / 0.08) : 0;
            data[i] = low * (Math.exp(-t / 0.42) + early * 0.4) * (t < 0.004 ? t / 0.004 : 1);
        }
    }
    return ir;
}

/** Les nœuds du graphe, et le tampon de la sonde de crête. */
export function buildGraph(c: AudioContext) {
    const gain = (value = 1) => {
        const g = c.createGain();
        g.gain.value = value;
        return g;
    };
    const master = gain();
    const focus = gain();
    const compressor = c.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 8;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.25;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0;
    limiter.release.value = 0.1;
    const meter = c.createAnalyser();
    meter.fftSize = 2048;
    const clip = c.createWaveShaper();
    clip.curve = softClipCurve();
    clip.oversample = '2x';
    const out = gain();
    master.connect(focus).connect(compressor).connect(limiter).connect(meter).connect(clip).connect(out);
    out.connect(c.destination);
    const sfx = gain();
    const sfxPause = gain();
    const ambience = gain();
    const duck = gain();
    // Colle de l'ambiance : la pluie forte et la cascade proche restent sous les sons de jeu.
    const glue = c.createDynamicsCompressor();
    glue.threshold.value = -26;
    glue.knee.value = 10;
    glue.ratio.value = 2.5;
    glue.attack.value = 0.05;
    glue.release.value = 0.5;
    const ambiencePause = gain();
    const ui = gain();
    const music = gain();
    sfx.connect(sfxPause).connect(master);
    ambience.connect(duck).connect(glue).connect(ambiencePause).connect(master);
    ui.connect(master);
    music.connect(master);
    const reverb = c.createConvolver();
    reverb.buffer = forestImpulse(c);
    const sfxSend = gain(0.12);
    const ambienceSend = gain(0.06);
    sfxPause.connect(sfxSend).connect(reverb);
    ambiencePause.connect(ambienceSend).connect(reverb);
    reverb.connect(master);
    return {
        master,
        focus,
        limiter,
        out,
        meter,
        sfx,
        sfxPause,
        ambience,
        duck,
        ambiencePause,
        ui,
        music,
        sfxSend,
        ambienceSend,
        probe: new Float32Array(meter.fftSize),
    };
}

export type AudioGraph = ReturnType<typeof buildGraph>;
