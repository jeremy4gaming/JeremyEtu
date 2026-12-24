/** Share of the course already run, as the players read it. */
export function progressPercent(x: number, levelLength: number) {
    return Math.min(100, Math.round((x / Math.max(levelLength, 1)) * 100));
}
