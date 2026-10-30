// Pure transport shared by the visual mockup and its optional audio sketch.
export function beatPosition(seconds: number, bpm: number) {
    const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const tempo = Number.isFinite(bpm) ? Math.min(200, Math.max(40, bpm)) : 96;
    const beats = safeSeconds * tempo / 60;
    const whole = Math.floor(beats);
    return { seconds: safeSeconds, bpm: tempo, beats, whole, beat: whole % 4, bar: Math.floor(beats / 4) + 1, phase: beats - whole };
}

export function createBeatClock({ bpm = 96, now = () => performance.now() / 1000 }: { bpm?: number, now?: () => number } = {}) {
    let tempo = beatPosition(0, bpm).bpm;
    let anchor = now();
    let offset = 0;
    let paused = false;
    const seconds = () => offset + (paused ? 0 : Math.max(0, now() - anchor));
    return {
        position: () => beatPosition(seconds(), tempo),
        pause() {
            if (paused) return;
            offset = seconds();
            paused = true;
        },
        resume() {
            if (!paused) return;
            anchor = now();
            paused = false;
        },
        reset(nextBpm: number = tempo) {
            tempo = beatPosition(0, nextBpm).bpm;
            anchor = now();
            offset = 0;
        },
        seek(nextSeconds: number) {
            offset = Number.isFinite(nextSeconds) ? Math.max(0, nextSeconds) : 0;
            anchor = now();
        },
        setTempo(nextBpm: number) {
            // Changing tempo preserves the beat, rather than jumping the phrase.
            offset = beatPosition(seconds(), tempo).beats * 60 / beatPosition(0, nextBpm).bpm;
            tempo = beatPosition(0, nextBpm).bpm;
            anchor = now();
        },
        get paused() { return paused; }
    };
}
