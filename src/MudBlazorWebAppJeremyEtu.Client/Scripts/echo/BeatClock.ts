// Pure transport shared by the visual mockup and its optional audio sketch.
export function beatPosition(seconds: number, bpm: number) {
    const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    const tempo = Number.isFinite(bpm) ? Math.min(200, Math.max(40, bpm)) : 96;
    const beats = (safeSeconds * tempo) / 60;
    const whole = Math.floor(beats);
    return {
        seconds: safeSeconds,
        bpm: tempo,
        beats,
        whole,
        beat: whole % 4,
        bar: Math.floor(beats / 4) + 1,
        phase: beats - whole,
    };
}
