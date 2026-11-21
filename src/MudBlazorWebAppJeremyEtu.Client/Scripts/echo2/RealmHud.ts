// HUD du monde ouvert, dans l'esprit sobre du reste (Hud.ts) : peu d'éléments, seulement quand ils servent.
// - Sous les éclats (en haut à gauche) : les Gouttes de Source, « n / total » (visibles avec les autres compteurs) ;
// - en grand au centre, un instant : « Goutte de Source ! » et le titre de l'objectif ;
// - en haut au milieu : le nom du quartier où l'on entre ; le chrono d'une course ; la jauge du gardien éveillé ;
// - en bas : l'invite « Parler » près d'un habitant, puis la bulle de dialogue (nom, réplique qui s'écrit, suite).
// Les lecteurs d'écran entendent les Gouttes, les quêtes, les courses, le gardien et chaque réplique.

import { dialog, dwellerNear } from './Dwellers.ts';
import type { Room } from './Room.ts';
import type { SimEvent, State } from './Types.ts';

const DROP = `<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 2C12 2 3 14 3 20a9 9 0 0 0 18 0C21 14 12 2 12 2Z" fill="#8ff0e4" stroke="#0f5a5a" stroke-width="1.8"/><path d="M8 19a4.5 4.5 0 0 0 3 5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/><circle cx="12" cy="20" r="3.2" fill="#ffd27a" opacity=".85"/></svg>`;

export interface RealmHud {
    /** `paused` : jeu en pause ; `keys` : la touche et le bouton de la frappe (texte de l'invite). */
    update(s: State, events: readonly SimEvent[], dt: number, paused: boolean, keys: string): void;
    setMode(mode: 'auto' | 'always' | 'hidden'): void;
    dispose(): void;
}

const seconds = (t: number) => `${t.toFixed(1).replace('.', ',')} s`;

export function createRealmHud(host: HTMLElement, room: Room): RealmHud {
    const drops = (room.pickups ?? []).flatMap((p, i) => (p.kind === 'drop' ? [i] : []));
    const root = document.createElement('div');
    root.className = 'e2-hud e2-realm-hud';
    root.innerHTML = `
        <div class="e2-hud-drops"${drops.length ? '' : ' hidden'}>${DROP}<b data-r="drops">0</b><span>/ ${drops.length}</span></div>
        <div class="e2-banner" hidden><span data-r="kicker"></span><strong data-r="banner"></strong></div>
        <div class="e2-race" hidden><span data-r="race-name"></span><b data-r="race-time"></b></div>
        <div class="e2-boss" hidden><span data-r="boss-name"></span><i data-r="boss-pips"></i></div>
        <div class="e2-district" hidden></div>
        <p class="e2-prompt" hidden></p>
        <div class="e2-dialog" hidden><span data-r="who"></span><p data-r="line"></p><i aria-hidden="true">▼</i></div>
        <p class="e2-sr" aria-live="polite"></p>`;
    host.append(root);
    const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    const el = {
        drops: q('.e2-hud-drops'),
        dropsText: q('[data-r="drops"]'),
        banner: q('.e2-banner'),
        kicker: q('[data-r="kicker"]'),
        bannerText: q('[data-r="banner"]'),
        race: q('.e2-race'),
        raceName: q('[data-r="race-name"]'),
        raceTime: q('[data-r="race-time"]'),
        boss: q('.e2-boss'),
        bossName: q('[data-r="boss-name"]'),
        bossPips: q('[data-r="boss-pips"]'),
        district: q('.e2-district'),
        prompt: q('.e2-prompt'),
        dialog: q('.e2-dialog'),
        who: q('[data-r="who"]'),
        line: q('[data-r="line"]'),
        live: q('.e2-sr'),
    };
    let mode: 'auto' | 'always' | 'hidden' = 'auto';
    let bannerFor = 0;
    let districtFor = 0;
    let raceFor = 0;
    let shownDrops = -1;
    let shownLine = '';
    let typed = 0;
    let shownRace = '';
    let shownBoss = '';
    let raceIndex = -1;
    let lastName = '';
    let still = 0;
    let dropsFor = 0;
    const known = drops.map(() => false);

    const banner = (kicker: string, text: string, time = 3.2) => {
        el.kicker.textContent = kicker;
        el.bannerText.textContent = text;
        el.banner.hidden = false;
        el.banner.classList.remove('e2-banner-out');
        bannerFor = time;
        el.live.textContent = `${kicker} ${text}`;
    };

    /** La Goutte qui vient d'être ramassée : son titre d'objectif. */
    const newDrop = (s: State) => {
        for (let k = 0; k < drops.length; k += 1) {
            if (known[k] || !s.taken[drops[k]!]) continue;
            known[k] = true;
            const id = room.pickups![drops[k]!]!.objective;
            return room.objectives?.find((o) => o.id === id)?.title ?? '';
        }
        return '';
    };

    const announce = (s: State, events: readonly SimEvent[]) => {
        if (events.includes('drop')) banner('Goutte de Source !', newDrop(s));
        if (events.includes('district') && s.realm.district >= 0) {
            el.district.textContent = room.districts![s.realm.district]!.name;
            el.district.hidden = false;
            el.district.classList.remove('e2-banner-out');
            districtFor = 2.6;
        }
        if (events.includes('questGiven')) el.live.textContent = 'Nouvelle quête : voir le journal.';
        if (events.includes('questDone')) banner('Quête accomplie', lastName, 2.2);
        if (events.includes('solved')) banner('Énigme résolue', '', 1.8);
        if (events.includes('lantern')) el.live.textContent = 'Lanterne allumée : voyage rapide depuis la carte.';
        if (events.includes('bossDown')) banner('Gardien apaisé', room.guardians?.[0]?.name ?? '');
    };

    const renderRace = (s: State, events: readonly SimEvent[], dt: number) => {
        const r = s.realm;
        if (r.race >= 0) raceIndex = r.race;
        if (events.includes('raceWon') && raceIndex >= 0) {
            raceFor = 2.5;
            el.raceTime.textContent = `${seconds(r.raceTime)} · record ${seconds(r.records[raceIndex]!)}`;
            el.live.textContent = `Course gagnée en ${seconds(r.raceTime)}.`;
        }
        if (events.includes('raceFail')) {
            raceFor = 2;
            el.raceTime.textContent = 'Raté';
        }
        raceFor = Math.max(0, raceFor - dt);
        el.race.hidden = r.race < 0 && raceFor <= 0;
        if (r.race < 0) return;
        const race = room.races![r.race]!;
        const text = `${race.name}|${Math.floor(r.raceTime * 10)}`;
        if (text === shownRace) return;
        if (!shownRace.startsWith(race.name)) el.live.textContent = `Course : ${race.name}, ${race.time} secondes.`;
        shownRace = text;
        el.raceName.textContent = race.name;
        el.raceTime.textContent = `${seconds(r.raceTime)} / ${race.time} s`;
        el.race.classList.toggle('e2-race-hurry', race.time - r.raceTime < 5);
    };

    const renderBoss = (s: State) => {
        const k = s.realm.guardians.findIndex((g) => g.phase !== 'sleep' && g.phase !== 'down');
        el.boss.hidden = k < 0;
        if (k < 0) return;
        const g = s.realm.guardians[k]!;
        const max = room.guardians![k]!.hp ?? 3;
        const text = `${k}|${g.hp}`;
        if (text === shownBoss) return;
        shownBoss = text;
        el.bossName.textContent = room.guardians![k]!.name;
        el.bossPips.innerHTML = Array.from({ length: max }, (_, i) => `<em class="${i < g.hp ? 'on' : ''}"></em>`).join(
            ''
        );
    };

    const renderTalk = (s: State, dt: number, keys: string) => {
        const d = dialog(s, room);
        el.dialog.hidden = !d;
        const near = !d && room.dwellers && s.mode === 'ground' ? dwellerNear(s) : -1;
        el.prompt.hidden = near < 0;
        if (near >= 0) el.prompt.textContent = `${keys} : parler à ${room.dwellers![near]!.name}`;
        if (!d) {
            shownLine = '';
            return;
        }
        const key = `${d.name}|${d.index}|${d.text}`;
        if (key !== shownLine) {
            shownLine = key;
            lastName = d.name;
            typed = 0;
            el.who.textContent = d.name;
            el.live.textContent = `${d.name} : ${d.text}`;
        }
        // La réplique s'écrit (environ 60 lettres par seconde).
        const before = Math.floor(typed);
        typed = Math.min(d.text.length, typed + dt * 60);
        if (Math.floor(typed) !== before || before === 0)
            el.line.textContent = d.text.slice(0, Math.max(1, Math.floor(typed)));
    };

    /** Compteur des Gouttes : comme les éclats, après un ramassage, quand Brin s'arrête, en pause. */
    const renderDrops = (s: State, events: readonly SimEvent[], dt: number, paused: boolean) => {
        if (s.realm.drops !== shownDrops) {
            el.dropsText.textContent = String(s.realm.drops);
            if (shownDrops >= 0) {
                el.drops.classList.remove('e2-pop');
                void el.drops.offsetWidth;
                el.drops.classList.add('e2-pop');
            }
            shownDrops = s.realm.drops;
        }
        if (events.includes('drop') || events.includes('shard') || events.includes('memory')) dropsFor = 3;
        dropsFor = Math.max(0, dropsFor - dt);
        still = s.mode === 'ground' && Math.hypot(s.vx, s.vz) < 0.2 ? still + dt : 0;
        el.drops.classList.toggle('e2-hud-on', mode === 'always' || paused || still > 1.2 || dropsFor > 0);
    };

    return {
        update(s, events, dt, paused, keys) {
            root.hidden = mode === 'hidden';
            announce(s, events);
            renderDrops(s, events, dt, paused);
            bannerFor = Math.max(0, bannerFor - dt);
            if (bannerFor < 0.4 && !el.banner.hidden) el.banner.classList.add('e2-banner-out');
            if (bannerFor <= 0) el.banner.hidden = true;
            districtFor = Math.max(0, districtFor - dt);
            if (districtFor < 0.5) el.district.classList.add('e2-banner-out');
            if (districtFor <= 0) el.district.hidden = true;
            renderRace(s, events, dt);
            renderBoss(s);
            renderTalk(s, dt, keys);
        },
        setMode(next) {
            mode = next;
        },
        dispose() {
            root.remove();
        },
    };
}
