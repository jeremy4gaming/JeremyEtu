import { audioEngine, ensureAudio, requireMix } from './engine.ts';
import { getGrooveSettings } from './grooves.ts';
import { scheduleBassLine, scheduleHarmony } from './harmony.ts';
import { scheduleArpeggio, scheduleEarCandy, scheduleLead } from './lead.ts';
import { playPercussion } from './percussion.ts';
import type { AudioProfile, BarFrame } from './types.ts';

export function scheduleMusicBeat(profile: AudioProfile) {
    audioEngine.routingBus = 'music';
    const context = ensureAudio();
    if (!context) {
        return;
    }

    const mixState = requireMix();
    const beat = mixState.beat;
    const beatDuration = 60 / profile.tempo;
    const start = Math.max(context.currentTime + 0.04, mixState.nextBeatTime || 0);
    const step = beatDuration / 4;
    const bar: BarFrame = {
        profile,
        groove: getGrooveSettings(profile.beat),
        barBeat: beat % 16,
        phrase: Math.floor(beat / 16) % 4,
        sectionBeat: beat % 64,
        start,
        step,
    };

    scheduleDrums(bar);
    scheduleBassLine(bar);
    scheduleHarmony(bar);
    scheduleLead(bar);
    scheduleArpeggio(bar);
    scheduleEarCandy(bar);

    mixState.beat += 1;
    mixState.nextBeatTime = start + beatDuration;
}

function scheduleDrums(bar: BarFrame) {
    scheduleKicks(bar);
    scheduleSnare(bar);
    scheduleHats(bar);
    if (bar.sectionBeat === 32 || bar.sectionBeat === 48) {
        playPercussion('impact', bar.start);
    }
}

function scheduleKicks({ groove, barBeat, sectionBeat, start, step }: BarFrame) {
    const isDrop = sectionBeat >= 32;
    if (barBeat % 4 === 0 || (groove.density > 0.95 && barBeat % 8 === 6)) {
        playPercussion(groove.kick, start);
    }
    if (isDrop && barBeat % 4 === 2 && groove.density > 0.88) {
        playPercussion(groove.kick, start + step * 1.9);
    }
}

function scheduleSnare({ groove, barBeat, start, step }: BarFrame) {
    if (barBeat % 8 === 4 || (groove.density > 0.9 && barBeat % 16 === 14)) {
        playPercussion(groove.snare, start + step * 0.1);
    }
}

function scheduleHats({ groove, barBeat, sectionBeat, start, step }: BarFrame) {
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (barBeat % 2 === 1 || groove.density > 0.85) {
        playPercussion('hat', start + step * (barBeat % 2 === 0 ? 2 : 1.45));
    }
    if (isBuild && barBeat >= 8) {
        playPercussion('hat', start + step * 0.9);
        playPercussion('hat', start + step * 2.45);
    }
    if (barBeat % 8 === 7 && groove.density > 0.65) {
        playPercussion('openHat', start + step * 2.6);
    }
}
