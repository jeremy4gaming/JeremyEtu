/** A whole number of 32 bits, never 0. */
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1;
