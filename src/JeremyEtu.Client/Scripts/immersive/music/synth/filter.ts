// A filter that can move while it plays without a click (state variable, trapezoidal integration).
export class Filter {
    #first = 0;
    #second = 0;
    #damping = 1;
    #a1 = 1;
    #a2 = 0;
    #a3 = 0;
    readonly #sampleRate: number;

    constructor(sampleRate: number) {
        this.#sampleRate = sampleRate;
    }

    /** `resonance` from 0, flat, to 1, where the filter sings by itself. */
    tune(frequency: number, resonance: number) {
        const g = Math.tan((Math.PI * Math.min(frequency, this.#sampleRate * 0.45)) / this.#sampleRate);
        this.#damping = 2 - 1.9 * resonance;
        this.#a1 = 1 / (1 + g * (g + this.#damping));
        this.#a2 = g * this.#a1;
        this.#a3 = g * this.#a2;
    }

    low(input: number) {
        this.#run(input);
        return this.#lowpass;
    }

    high(input: number) {
        this.#run(input);
        return input - this.#damping * this.#bandpass - this.#lowpass;
    }

    band(input: number) {
        this.#run(input);
        return this.#bandpass * this.#damping;
    }

    #lowpass = 0;
    #bandpass = 0;

    #run(input: number) {
        const rest = input - this.#second;
        this.#bandpass = this.#a1 * this.#first + this.#a2 * rest;
        this.#lowpass = this.#second + this.#a2 * this.#first + this.#a3 * rest;
        this.#first = 2 * this.#bandpass - this.#first;
        this.#second = 2 * this.#lowpass - this.#second;
    }
}
