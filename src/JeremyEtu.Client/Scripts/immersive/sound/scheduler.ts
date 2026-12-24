import { GROOVES } from './grooves.ts';
import { scheduleBassLine, scheduleHarmony } from './harmony.ts';
import { scheduleArpeggio, scheduleEarCandy, scheduleLead } from './lead.ts';
import { playPercussion } from './percussion.ts';
import type { AudioProfile, BeatFrame, Bus, MusicCursor } from './types.ts';

/** Writes the next beat, and moves the cursor to the one after. */
export function scheduleMusicBeat(bus: Bus, cursor: MusicCursor, profile: AudioProfile) {
    const { beat } = cursor;
    const beatDuration = 60 / profile.tempo;
    const start = Math.max(bus.context.currentTime + 0.04, cursor.nextBeatTime);
    const step = beatDuration / 4;
    const frame: BeatFrame = {
        bus,
        profile,
        groove: GROOVES[profile.beat],
        barBeat: beat % 16,
        phrase: Math.floor(beat / 16) % 4,
        sectionBeat: beat % 64,
        start,
        step,
    };

    scheduleDrums(frame);
    scheduleBassLine(frame);
    scheduleHarmony(frame);
    scheduleLead(frame);
    scheduleArpeggio(frame);
    scheduleEarCandy(frame);

    cursor.beat += 1;
    cursor.nextBeatTime = start + beatDuration;
}

function scheduleDrums(frame: BeatFrame) {
    scheduleKicks(frame);
    scheduleSnare(frame);
    scheduleHats(frame);
    if (frame.sectionBeat === 32 || frame.sectionBeat === 48) {
        playPercussion(frame.bus, 'impact', frame.start);
    }
}

function scheduleKicks({ bus, groove, barBeat, sectionBeat, start, step }: BeatFrame) {
    const isDrop = sectionBeat >= 32;
    if (barBeat % 4 === 0 || (groove.density > 0.95 && barBeat % 8 === 6)) {
        playPercussion(bus, groove.kick, start);
    }
    if (isDrop && barBeat % 4 === 2 && groove.density > 0.88) {
        playPercussion(bus, groove.kick, start + step * 1.9);
    }
}

function scheduleSnare({ bus, groove, barBeat, start, step }: BeatFrame) {
    if (barBeat % 8 === 4 || (groove.density > 0.9 && barBeat % 16 === 14)) {
        playPercussion(bus, groove.snare, start + step * 0.1);
    }
}

function scheduleHats({ bus, groove, barBeat, sectionBeat, start, step }: BeatFrame) {
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (barBeat % 2 === 1 || groove.density > 0.85) {
        playPercussion(bus, 'hat', start + step * (barBeat % 2 === 0 ? 2 : 1.45));
    }
    if (isBuild && barBeat >= 8) {
        playPercussion(bus, 'hat', start + step * 0.9);
        playPercussion(bus, 'hat', start + step * 2.45);
    }
    if (barBeat % 8 === 7 && groove.density > 0.65) {
        playPercussion(bus, 'openHat', start + step * 2.6);
    }
}
