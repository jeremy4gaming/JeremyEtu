// The HUD of a run, written by the script image after image: nothing crosses to .NET while the player plays, and the page
// only hears of a start, a stop and an end. Blazor renders an empty `.im-hud`, and never touches what is in it.
import { clamp01 } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';
import { vehicleAt } from '../course.ts';
import type { Mode } from '../gameplay.ts';
import type { OpenLevel } from '../state.ts';
import { courseId, state } from './context.ts';
import { getCollectedBigCoinSet } from './economy-store.ts';
import { rivals } from './rivals.ts';

const TEMPLATE = `
<p class="im-run"><strong data-ref="percent"></strong><span data-ref="attempt"></span></p>
<div class="im-track" data-ref="track" role="progressbar" aria-label="Progression" aria-valuemin="0" aria-valuemax="100">
  <span class="im-track-bar"><i class="im-fill" data-ref="fill"></i></span>
  <i class="im-record" data-ref="record"></i>
  <i class="im-runner is-you" data-ref="you"></i>
</div>
<p class="im-coins" data-ref="coins" role="img"><i></i><i></i><i></i></p>
<button type="button" class="round" data-ref="pause" aria-label="Pause" title="Pause (Échap)"><svg class="icon is-solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5h3.6v13H7zM13.4 5.5H17v13h-3.6z" /></svg></button>
<p class="im-crash" role="status"><strong data-ref="crashed"></strong><span data-ref="beaten"></span></p>`;

const REFS = ['track', 'fill', 'record', 'you', 'percent', 'attempt', 'coins', 'pause', 'crashed', 'beaten'] as const;
type Ref = (typeof REFS)[number];

export interface Hud {
    root: HTMLElement;
    refs: Readonly<Record<Ref, HTMLElement>>;
    /** The others on the track. */
    runners: Map<string, HTMLElement>;
    /** What the button does, once for each vehicle: the try in which it first comes. */
    explained: Set<Mode>;
    tip: { element: HTMLElement; mode: Mode; attempts: number } | null;
    /** What was written last. */
    percent: number;
}

export function mountHud(root: HTMLElement, onPause: () => void): Hud {
    const place = required(root.querySelector<HTMLElement>('.im-hud'), '.im-hud');
    place.innerHTML = TEMPLATE;
    const find = (ref: Ref) => required(place.querySelector<HTMLElement>(`[data-ref=${ref}]`), ref);
    const refs = Object.fromEntries(REFS.map((ref) => [ref, find(ref)])) as Record<Ref, HTMLElement>;
    refs.pause.addEventListener('click', onPause);
    root.dataset['phase'] = 'lobby';
    return { root, refs, runners: new Map(), explained: new Set(), tip: null, percent: -1 };
}

const percentOf = (progress: number) => `${progress}\u00A0%`;
const at = (share: number) => `translateX(${(clamp01(share) * 100).toFixed(2)}%)`;

/** A try starts: what does not move until its end. */
export function resetHud() {
    const { view, race, records, presence } = state;
    const { hud } = view;
    if (!hud) return;
    const { refs } = hud;
    const best = records[courseId() ?? ''] ?? 0;
    refs.attempt.textContent = `Essai\u00A0${race.attempts}`;
    refs.record.hidden = best === 0;
    refs.record.style.transform = at(best / 100);
    refs.you.style.setProperty('--runner', presence.color);
    hud.percent = -1;
    showCoins();
}

/** The big coins of the course, found in this run or in an earlier one. */
export function showCoins() {
    const { coins } = state.view.hud?.refs ?? {};
    if (!coins) return;
    const found = getCollectedBigCoinSet(courseId()).size;
    coins.dataset['found'] = String(found);
    coins.setAttribute('aria-label', `Grosses pièces : ${found} sur ${coins.childElementCount}`);
}

export function showCrash() {
    const { view, race } = state;
    if (!view.hud) return;
    view.hud.refs.crashed.textContent = percentOf(race.progress);
    view.hud.refs.beaten.textContent = race.isRecord ? 'Nouveau record' : '';
}

/** Asked at every image, with where the player is. */
export function drawHud({ course }: OpenLevel, x: number) {
    const { view, race } = state;
    const { hud } = view;
    if (!hud) return;
    if (hud.root.dataset['phase'] !== race.phase) hud.root.dataset['phase'] = race.phase;
    if (race.phase === 'lobby') return;
    const { refs } = hud;
    const share = x / course.length;
    refs.fill.style.transform = `translateX(-100%) ${at(share)}`;
    refs.you.style.transform = at(share);
    placeRivals(hud);
    if (hud.percent === race.progress) return;
    hud.percent = race.progress;
    refs.percent.textContent = percentOf(race.progress);
    refs.track.setAttribute('aria-valuenow', String(race.progress));
    // Two beats before the portal of a new vehicle, there is still time to read.
    explain(hud, vehicleAt(course, x + 2 * race.physics.speed).mode);
}

function placeRivals({ refs, runners }: Hud) {
    const gone = new Set(runners.keys());
    for (const { id, color, share } of rivals()) {
        gone.delete(id);
        let runner = runners.get(id);
        if (!runner) {
            runner = document.createElement('i');
            runner.className = 'im-runner';
            runners.set(id, runner);
            // Behind the player.
            refs.you.before(runner);
        }
        runner.style.setProperty('--runner', color);
        runner.style.transform = at(share);
    }
    for (const id of gone) {
        runners.get(id)?.remove();
        runners.delete(id);
    }
}

const HELD = { keys: 'Maintiens <kbd>Espace</kbd>', touch: 'Garde le doigt posé' };
const PRESSED = { keys: 'Appuie sur <kbd>Espace</kbd>', touch: 'Touche l’écran' };
const TIPS: Readonly<Record<Mode, typeof HELD & { effect: string }>> = {
    Cube: { ...PRESSED, effect: 'pour sauter' },
    Ship: { ...HELD, effect: 'pour monter' },
    Ball: { ...PRESSED, effect: 'pour changer de côté' },
    Dart: { ...HELD, effect: 'pour monter' },
    Saucer: { ...PRESSED, effect: 'pour rebondir en l’air' },
    Bolt: { ...PRESSED, effect: 'pour passer en face d’un coup' },
};

function explain(hud: Hud, mode: Mode) {
    const { attempts } = state.race;
    const { tip, explained } = hud;
    if (tip?.mode === mode && tip.attempts === attempts) return;
    tip?.element.remove();
    hud.tip = null;
    if (explained.has(mode)) return;
    explained.add(mode);
    const { keys, touch, effect } = TIPS[mode];
    const element = document.createElement('p');
    element.className = 'im-tip';
    element.setAttribute('role', 'status');
    element.innerHTML = `<span class="is-keys">${keys}</span><span class="is-touch">${touch}</span> ${effect}`;
    hud.root.querySelector('.im-hud')?.append(element);
    hud.tip = { element, mode, attempts };
}
