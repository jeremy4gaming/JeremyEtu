// Periodic waves are built on first use per context; without PeriodicWave support the
// named oscillator type is used instead.
export function createWaveSetter(context: BaseAudioContext) {
    const waves: Record<string, PeriodicWave | OscillatorType> = {};
    function wave(name: string, partials: number[], fallback: OscillatorType): PeriodicWave | OscillatorType {
        if (!waves[name]) {
            if (context.createPeriodicWave) {
                const imag = Float32Array.from([0, ...partials]);
                waves[name] = context.createPeriodicWave(new Float32Array(imag.length), imag);
            } else waves[name] = fallback;
        }
        return waves[name];
    }
    const isWaveName = (value: PeriodicWave | OscillatorType): value is OscillatorType => typeof value === 'string';
    return (oscillator: OscillatorNode, name: string, partials: number[], fallback: OscillatorType) => {
        const value = wave(name, partials, fallback);
        if (isWaveName(value)) oscillator.type = value;
        else oscillator.setPeriodicWave(value);
    };
}
