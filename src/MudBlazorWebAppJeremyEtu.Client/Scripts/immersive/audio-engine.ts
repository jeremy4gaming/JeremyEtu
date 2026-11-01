import { reportIgnoredError } from './util.ts';

// Graphe Web Audio du jeu Immersive : contexte, bus de routage et compresseur.
// Les réglages (activation, volumes) et le planificateur musical restent côté jeu.

export interface AudioSettings {
    enabled: boolean;
    musicVolume: number;
    sfxVolume: number;
}

export class AudioEngine {
    context: AudioContext | null;
    master: GainNode | null;
    compressor: DynamicsCompressorNode | null;
    musicGain: GainNode | null;
    sfxGain: GainNode | null;
    routingBus: 'music' | 'sfx';

    constructor() {
        this.context = null;
        this.master = null;
        this.compressor = null;
        this.musicGain = null;
        this.sfxGain = null;
        this.routingBus = 'sfx';
    }

    ensure(settings: AudioSettings) {
        if (!settings.enabled) {
            return null;
        }

        if (this.context) {
            if (this.context.state === 'suspended') {
                void this.context.resume().catch((error) => reportIgnoredError('audio.resume', error));
            }
            this.applyMix(settings);
            return this.context;
        }

        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) {
            return null;
        }

        const context = new AudioContext();
        const master = context.createGain();
        const compressor = context.createDynamicsCompressor();
        const musicGain = context.createGain();
        const sfxGain = context.createGain();
        master.gain.value = 0.82;
        compressor.threshold.value = -14;
        compressor.knee.value = 16;
        compressor.ratio.value = 5;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.2;
        musicGain.connect(master);
        sfxGain.connect(master);
        master.connect(compressor);
        compressor.connect(context.destination);
        this.context = context;
        this.master = master;
        this.compressor = compressor;
        this.musicGain = musicGain;
        this.sfxGain = sfxGain;
        this.applyMix(settings);
        return context;
    }

    applyMix(settings: AudioSettings) {
        if (this.musicGain) {
            this.musicGain.gain.value = settings.enabled ? settings.musicVolume : 0;
        }
        if (this.sfxGain) {
            this.sfxGain.gain.value = settings.enabled ? settings.sfxVolume : 0;
        }
    }

    destination() {
        return this.routingBus === 'music' ? this.musicGain : this.sfxGain;
    }

    async close() {
        if (!this.context) {
            return;
        }

        try {
            await this.context.close();
        } catch (error) {
            reportIgnoredError('audio.close', error);
        }
        this.context = null;
        this.master = null;
        this.compressor = null;
        this.musicGain = null;
        this.sfxGain = null;
    }
}
