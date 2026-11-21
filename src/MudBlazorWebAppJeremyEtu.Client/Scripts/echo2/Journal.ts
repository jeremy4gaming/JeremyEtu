// Carte et journal du menu pause (monde ouvert). La carte : le relief ombré vu de dessus (calculé une fois), les
// quartiers, Brin, les lanternes (allumées : on clique pour y voyager, ou on choisit dans la liste), les Gouttes
// trouvées, les habitants qui attendent quelque chose, les courses, le gardien. Le journal : les Gouttes de Source par
// quartier (titre, trouvée ou indice), les quêtes en cours, les records des courses.

import { terrainHeight } from './Heightfield.ts';
import type { Room } from './Room.ts';
import type { State } from './Types.ts';

export interface Book {
    readonly element: HTMLElement;
    readonly isOpen: boolean;
    open(tab: 'map' | 'journal'): void;
    close(): void;
    dispose(): void;
}

const SIZE = 512;

/** Emprise carrée du monde : relief et boîtes (sauf les murs invisibles et les très grands sols). */
function worldBounds(room: Room) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    const add = (ax: number, az: number, w: number, d: number) => {
        x0 = Math.min(x0, ax);
        z0 = Math.min(z0, az);
        x1 = Math.max(x1, ax + w);
        z1 = Math.max(z1, az + d);
    };
    for (const f of room.terrain ?? []) add(f.x, f.z, f.w, f.d);
    for (const b of room.solids) if (b.kind !== 'hidden' && b.w * b.d < 40000) add(b.x, b.z, b.w, b.d);
    if (!Number.isFinite(x0)) return { x: -10, z: -10, w: 20, d: 20 };
    const size = Math.max(x1 - x0, z1 - z0, 10) + 8;
    return { x: (x0 + x1) / 2 - size / 2, z: (z0 + z1) / 2 - size / 2, w: size, d: size };
}

/** Couleur d'une altitude (eau, prés, bois, roche, cimes). */
function tint(y: number, water: number): [number, number, number] {
    if (y < water - 0.05) return [58, 112, 138];
    if (y < 12) return [96, 142, 72];
    if (y < 40) return [78, 118, 60];
    if (y < 80) return [122, 116, 96];
    return [198, 196, 190];
}

/** Fond de carte : relief ombré (lumière du nord-ouest), boîtes du niveau en plus sombre. */
function paintBase(room: Room, b: ReturnType<typeof worldBounds>): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(SIZE, SIZE);
    const step = b.w / SIZE;
    const waters = room.water ?? [];
    /** Surface de l'eau qui couvre (x, z), ou -Infinity. */
    const waterAt = (x: number, z: number) => {
        let top = -Infinity;
        for (const w of waters)
            if (x >= w.x && x <= w.x + w.w && z >= w.z && z <= w.z + w.d) top = Math.max(top, w.y + w.h);
        return top;
    };
    const at = (px: number, pz: number) => {
        const y = terrainHeight(room.terrain, b.x + px * step, b.z + pz * step);
        return Number.isFinite(y) ? y : 0;
    };
    for (let j = 0; j < SIZE; j += 1)
        for (let i = 0; i < SIZE; i += 1) {
            const y = at(i, j);
            const shade = Math.max(0.45, Math.min(1.35, 1 + ((at(i - 1, j - 1) - at(i + 1, j + 1)) / step) * 0.35));
            const [r, g, bl] = tint(y, waterAt(b.x + i * step, b.z + j * step));
            const k = (j * SIZE + i) * 4;
            img.data[k] = r * shade;
            img.data[k + 1] = g * shade;
            img.data[k + 2] = bl * shade;
            img.data[k + 3] = 255;
        }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = 'rgba(40, 34, 26, 0.45)';
    for (const s of room.solids) {
        if (s.kind === 'hidden' || s.w * s.d > 2500 || s.live) continue;
        ctx.fillRect((s.x - b.x) / step, (s.z - b.z) / step, Math.max(1, s.w / step), Math.max(1, s.d / step));
    }
    return canvas;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function createBook(
    host: HTMLElement,
    room: Room,
    state: State,
    o: { travel(i: number): void; close(): void; sound(kind: 'move' | 'open' | 'close' | 'confirm'): void }
): Book {
    const root = document.createElement('div');
    root.className = 'e2-book';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Carte et journal');
    root.innerHTML = `
        <div class="e2-book-card">
            <nav class="e2-book-tabs">
                <button type="button" data-tab="map">Carte</button>
                <button type="button" data-tab="journal">Journal</button>
                <button type="button" data-act="back">Retour</button>
            </nav>
            <section data-panel="map"><canvas width="${SIZE}" height="${SIZE}" aria-label="Carte du monde"></canvas>
                <div class="e2-book-side"><h3>Lanternes</h3><div data-lanterns></div><p class="e2-book-note">Une lanterne allumée : choisissez-la pour y voyager.</p></div></section>
            <section data-panel="journal" hidden><div data-journal></div></section>
        </div>`;
    host.append(root);
    const canvas = root.querySelector('canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const lanterns = root.querySelector('[data-lanterns]') as HTMLElement;
    const journal = root.querySelector('[data-journal]') as HTMLElement;
    const bounds = worldBounds(room);
    let base: HTMLCanvasElement | null = null;
    let isOpen = false;
    const toMap = (x: number, z: number): [number, number] => [
        ((x - bounds.x) / bounds.w) * SIZE,
        ((z - bounds.z) / bounds.d) * SIZE,
    ];

    const drawMap = () => {
        base ??= paintBase(room, bounds);
        ctx.drawImage(base, 0, 0);
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        for (const d of room.districts ?? []) {
            const [x, z] = toMap(d.x + d.w / 2, d.z + d.d / 2);
            ctx.fillStyle = 'rgba(20, 24, 18, 0.55)';
            ctx.fillText(d.name, x + 1, z + 1);
            ctx.fillStyle = '#f6f0dc';
            ctx.fillText(d.name, x, z);
        }
        const dot = (x: number, z: number, r: number, fill: string, stroke = 'rgba(0,0,0,0.6)') => {
            const [px, pz] = toMap(x, z);
            ctx.beginPath();
            ctx.arc(px, pz, r, 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.strokeStyle = stroke;
            ctx.stroke();
        };
        (room.pickups ?? []).forEach((p, i) => p.kind === 'drop' && state.taken[i] && dot(p.x, p.z, 3.5, '#8ff0e4'));
        (room.races ?? []).forEach((r) => dot(r.start.x, r.start.z, 4, '#ffd27a'));
        state.realm.dwellers.forEach((d, k) => {
            const q = room.dwellers![k]!.quest;
            dot(d.x, d.z, 4, q && d.stage < 3 ? (d.stage === 2 ? '#7ff3d8' : '#ffbf5a') : '#d9d2c0');
        });
        state.realm.guardians.forEach((g) => g.phase !== 'down' && dot(g.x, g.z, 6, '#c8452c'));
        (room.checkpoints ?? []).forEach((c, i) =>
            dot(c.x, c.z, 5.5, state.realm.lit[i] ? '#ffe08a' : '#6b6558', '#2b2118')
        );
        // Brin : une flèche dans le sens de son regard.
        const [bx, bz] = toMap(state.x, state.z);
        ctx.save();
        ctx.translate(bx, bz);
        ctx.rotate(-state.yaw + Math.PI);
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(6, 7);
        ctx.lineTo(0, 3);
        ctx.lineTo(-6, 7);
        ctx.closePath();
        ctx.fillStyle = '#ff6a3d';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
        ctx.lineWidth = 1;
    };

    const fillLanterns = () => {
        lanterns.innerHTML = (room.checkpoints ?? [])
            .map((c, i) =>
                state.realm.lit[i]
                    ? `<button type="button" data-travel="${i}">${esc(c.name ?? `Lanterne ${i + 1}`)}</button>`
                    : `<span class="e2-book-off">${esc(c.name ?? `Lanterne ${i + 1}`)} · éteinte</span>`
            )
            .join('');
    };

    const fillJournal = () => {
        const found = new Set(
            (room.pickups ?? []).flatMap((p, i) => (p.kind === 'drop' && state.taken[i] ? [p.objective] : []))
        );
        const groups = new Map<string, string[]>();
        for (const goal of room.objectives ?? []) {
            const key = goal.district ?? 'Ailleurs';
            const row = found.has(goal.id)
                ? `<li class="e2-found">${esc(goal.title)}</li>`
                : `<li>${esc(goal.title)}${goal.hint ? `<small>${esc(goal.hint)}</small>` : ''}</li>`;
            groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        const total = room.objectives?.length ?? 0;
        const quests = (room.dwellers ?? []).flatMap((d, k) => {
            const st = state.realm.dwellers[k]!.stage;
            if (!d.quest || st === 0 || st === 3) return [];
            const what = d.quest.what ?? (d.quest.kind === 'escort' ? 'l’accompagner' : (d.quest.item ?? ''));
            return [`<li>${esc(d.name)} : ${esc(what)}${st === 2 ? ' — <b>à rendre</b>' : ''}</li>`];
        });
        const races = (room.races ?? []).map(
            (r, k) =>
                `<li>${esc(r.name)} · ${state.realm.records[k]! > 0 ? `record ${state.realm.records[k]!.toFixed(1).replace('.', ',')} s` : `${r.time} s à battre`}</li>`
        );
        journal.innerHTML = `
            <h3>Gouttes de Source : ${found.size} / ${total}</h3>
            ${[...groups].map(([name, rows]) => `<h4>${esc(name)}</h4><ul>${rows.join('')}</ul>`).join('')}
            ${quests.length ? `<h3>Quêtes en cours</h3><ul>${quests.join('')}</ul>` : ''}
            ${races.length ? `<h3>Courses</h3><ul>${races.join('')}</ul>` : ''}`;
    };

    const show = (tab: 'map' | 'journal') => {
        for (const b of root.querySelectorAll<HTMLElement>('[data-tab]'))
            b.classList.toggle('e2-on', b.dataset['tab'] === tab);
        (root.querySelector('[data-panel="map"]') as HTMLElement).hidden = tab !== 'map';
        (root.querySelector('[data-panel="journal"]') as HTMLElement).hidden = tab !== 'journal';
        if (tab === 'map') {
            drawMap();
            fillLanterns();
        } else fillJournal();
    };

    const close = () => {
        if (!isOpen) return;
        isOpen = false;
        root.hidden = true;
        o.close();
    };
    root.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        const tab = t.closest<HTMLElement>('[data-tab]')?.dataset['tab'];
        const go = t.closest<HTMLElement>('[data-travel]')?.dataset['travel'];
        if (tab === 'map' || tab === 'journal') {
            o.sound('move');
            show(tab);
        } else if (go !== undefined) {
            o.sound('confirm');
            o.travel(Number(go));
            close();
        } else if (t.closest('[data-act="back"]')) close();
    });
    canvas.addEventListener('click', (e) => {
        const r = canvas.getBoundingClientRect();
        const px = ((e.clientX - r.left) / r.width) * SIZE;
        const pz = ((e.clientY - r.top) / r.height) * SIZE;
        const i = (room.checkpoints ?? []).findIndex((c, k) => {
            const [x, z] = toMap(c.x, c.z);
            return state.realm.lit[k] && Math.hypot(x - px, z - pz) < 12;
        });
        if (i < 0) return;
        o.sound('confirm');
        o.travel(i);
        close();
    });
    return {
        element: root,
        get isOpen() {
            return isOpen;
        },
        open(tab) {
            isOpen = true;
            root.hidden = false;
            show(tab);
            (root.querySelector(`[data-tab="${tab}"]`) as HTMLElement).focus({ preventScroll: true });
        },
        close,
        dispose() {
            root.remove();
        },
    };
}
