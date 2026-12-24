// Brush of the background: coloured triangles that pile up, drawn as one mesh for each plane.
import * as THREE from 'three/webgpu';

/** One layer repeats every PERIOD units; it is drawn twice so that the seam never shows. */
export const PERIOD = 64;

export type Point = [x: number, y: number];

export class Painter {
    readonly #positions: number[] = [];
    readonly #colors: number[] = [];

    triangle(a: Point, b: Point, c: Point, colorA: THREE.Color, colorB = colorA, colorC = colorA) {
        // Always counter-clockwise, whatever the order of the points.
        const turned = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0;
        const [second, third] = turned ? [c, b] : [b, c];
        const [colorSecond, colorThird] = turned ? [colorC, colorB] : [colorB, colorC];
        this.#positions.push(...a, 0, ...second, 0, ...third, 0);
        for (const color of [colorA, colorSecond, colorThird]) {
            this.#colors.push(color.r, color.g, color.b);
        }
    }

    quad(left: number, bottom: number, right: number, top: number, low: THREE.Color, high = low) {
        this.triangle([left, bottom], [right, bottom], [right, top], low, low, high);
        this.triangle([left, bottom], [right, top], [left, top], low, high, high);
    }

    disc([x, y]: Point, radius: number, center: THREE.Color, edge = center, segments = 36) {
        for (let index = 0; index < segments; index += 1) {
            const from = (index / segments) * Math.PI * 2;
            const to = ((index + 1) / segments) * Math.PI * 2;
            this.triangle(
                [x, y],
                [x + Math.cos(from) * radius, y + Math.sin(from) * radius],
                [x + Math.cos(to) * radius, y + Math.sin(to) * radius],
                center,
                edge,
                edge
            );
        }
    }

    ellipseRing([x, y]: Point, [width, height]: Point, thickness: number, tilt: number, color: THREE.Color) {
        const segments = 48;
        const at = (angle: number, grow: number): Point => {
            const px = Math.cos(angle) * (width + grow);
            const py = Math.sin(angle) * (height + grow * 0.35);
            return [x + px * Math.cos(tilt) - py * Math.sin(tilt), y + px * Math.sin(tilt) + py * Math.cos(tilt)];
        };
        for (let index = 0; index < segments; index += 1) {
            const from = (index / segments) * Math.PI * 2;
            const to = ((index + 1) / segments) * Math.PI * 2;
            this.triangle(at(from, 0), at(from, thickness), at(to, thickness), color);
            this.triangle(at(from, 0), at(to, thickness), at(to, 0), color);
        }
    }

    /** Fills below a crest line, from `high` on the crest to `low` at the base. */
    ridge(heightAt: (x: number) => number, base: number, low: THREE.Color, high: THREE.Color, step = 0.5) {
        for (let x = 0; x < PERIOD; x += step) {
            const next = x + step;
            const left = heightAt(x);
            const right = heightAt(next);
            this.triangle([x, base], [next, base], [next, right], low, low, high);
            this.triangle([x, base], [next, right], [x, left], low, high, high);
        }
    }

    geometry() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.#positions, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.#colors, 3));
        return geometry;
    }

    /** The same drawing twice, side by side. */
    repeated() {
        const count = this.#positions.length;
        for (let index = 0; index < count; index += 3) {
            this.#positions.push(
                (this.#positions[index] ?? 0) + PERIOD,
                this.#positions[index + 1] ?? 0,
                this.#positions[index + 2] ?? 0
            );
        }
        this.#colors.push(...this.#colors);
        return this.geometry();
    }
}

/** Crest made of waves that all close on the period. */
export function waves(base: number, ...parts: [turns: number, amplitude: number, phase: number][]) {
    return (x: number) =>
        parts.reduce(
            (height, [turns, amplitude, phase]) =>
                height + Math.sin((x / PERIOD) * Math.PI * 2 * turns + phase) * amplitude,
            base
        );
}

/** Repeatable pseudo-random numbers in [0, 1): a level always has the same landscape. */
export function randomFrom(seed: number) {
    let state = seed >>> 0 || 1;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}
