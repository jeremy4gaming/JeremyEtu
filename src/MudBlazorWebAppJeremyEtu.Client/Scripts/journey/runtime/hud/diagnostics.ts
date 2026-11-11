// `/journey?debug`: window.__JOURNEY_DIAGNOSTICS__.hud() reports the rider box
// (camera play-frame) and every visible HUD rect, with overlaps, for the
// automated safe-zone benchmark (presentation.md §8 B4). Additive key only.
import type { JourneyState } from '../State.ts';
import { frameOf } from './shared.ts';

type Zone = { left: number; top: number; right: number; bottom: number };

const HUD_SELECTORS = [
    '.hz-zone-a',
    '.hz-card',
    '.hz-caption',
    '.hz-memory',
    '.hz-combo',
    '.hz-notice',
    '.hz-route',
    '.hz-controls',
    '.hz-flow',
    '.hz-storm',
    '.hz-trick',
    '.hz-hazard',
    '.journey-touch',
];

export function installHudDiagnostics(state: JourneyState) {
    const diagnostics = typeof window !== 'undefined' ? window.__JOURNEY_DIAGNOSTICS__ : null;
    if (!diagnostics || typeof diagnostics !== 'object') return;
    (diagnostics as { hud?: () => unknown }).hud = () => hudReport(state);
}

function hudReport(state: JourneyState) {
    const frame = frameOf(state);
    const rider = frame?.riderScreen;
    const root = state.hud?.root;
    if (!frame || !rider || !root) return null;
    const unit = rider.pxPerUnit;
    // Rider box: ±1.5 u horizontally, 2.5 u above and 1 u below (presentation.md §3.6).
    const box = {
        left: rider.x - 1.5 * unit,
        right: rider.x + 1.5 * unit,
        top: rider.y - 2.5 * unit,
        bottom: rider.y + unit,
    };
    // Look-ahead: the next 1.5–7 u of route, from 1 u below to 4 u above the rider.
    const ahead = {
        left: rider.x + 1.5 * unit,
        right: rider.x + 7 * unit,
        top: rider.y - 4 * unit,
        bottom: rider.y + unit,
    };
    const { rects, overlaps } = measureHud(root, box, ahead);
    return {
        layout: frame.layout,
        zoom: frame.zoom,
        forkLook: frame.look,
        rider: {
            x: Math.round(rider.x),
            y: Math.round(rider.y),
            fx: +(rider.x / root.clientWidth).toFixed(3),
            fy: +(rider.y / root.clientHeight).toFixed(3),
        },
        riderBox: roundZone(box),
        ahead: roundZone(ahead),
        rects,
        overlaps,
    };
}

function measureHud(root: HTMLElement, box: Zone, ahead: Zone) {
    const rects: Record<string, Zone> = {};
    const overlaps: string[] = [];
    for (const selector of HUD_SELECTORS) {
        const element = root.querySelector(selector) as HTMLElement | null;
        if (!element || !isReported(element)) continue;
        const r = element.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        rects[selector] = {
            left: Math.round(r.left),
            top: Math.round(r.top),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
        };
        for (const [name, zone] of [
            ['rider', box],
            ['ahead', ahead],
        ] as [string, Zone][]) {
            if (overlapsZone(r, zone)) overlaps.push(`${selector}∩${name}`);
        }
    }
    return { rects, overlaps };
}

// Flow V4: the callout and the combo row keep their box while idle (opacity 0).
function isReported(element: HTMLElement) {
    return (
        !element.hidden &&
        element.offsetParent !== null &&
        element.dataset['on'] !== 'off' &&
        element.dataset['live'] !== 'off'
    );
}

function overlapsZone(r: Zone, zone: Zone) {
    return r.left < zone.right && r.right > zone.left && r.top < zone.bottom && r.bottom > zone.top;
}

function roundZone(zone: Zone) {
    return {
        left: Math.round(zone.left),
        top: Math.round(zone.top),
        right: Math.round(zone.right),
        bottom: Math.round(zone.bottom),
    };
}
