// The check of a score, open to everyone: the request can be changed by hand, and the answer is the one of the real
// server (Features/Immersive/RaceEndpoints.cs).
import type { LevelData } from '../../immersive/course.ts';
import { required } from '../../shared/required.ts';
import { find } from '../find.ts';
import { drawLane, percent } from './drawings.ts';
import { replay } from './screens.ts';
import type { Attempt } from './screens.ts';
import { toElement } from './shapes.ts';

interface Answer {
    percentage: number;
    finished: boolean;
    steps: number;
    x: number;
    milliseconds: number;
}

interface Request {
    levelId: string;
    button: readonly number[];
    percentage?: number;
}

/** What each example changes in a true run. */
const EXAMPLES: Record<string, (button: readonly number[]) => Partial<Request>> = {
    run: () => ({}),
    claim: () => ({ button: [], percentage: 100 }),
    // A press in the middle of the run, and its release.
    missing: (button) => ({ button: button.toSpliced(2 * Math.floor(button.length / 4), 2) }),
    // The robot lets go fifteen steps after its first press: the cube, which jumps for sixty steps, is still in the air.
    air: ([down = 0, up = 0, ...others]) => ({ button: [down, up, up + 5, up + 8, ...others] }),
    unknown: () => ({ levelId: 'course-inventee' }),
};

export const writeRequest = ({ levelId, button, ...others }: Request) =>
    [
        `{\n  "levelId": "${levelId}",\n  "button": [${button.join(', ')}]`,
        ...Object.entries(others).map(([name, value]) => `,\n  "${name}": ${value}`),
        '\n}',
    ].join('');

/** The button of a request for this course, or null when it holds none. */
function readButton(text: string, courseId: string): number[] | null {
    try {
        const { levelId, button } = JSON.parse(text) as { levelId?: unknown; button?: unknown };
        return levelId === courseId && Array.isArray(button) && button.every(Number.isInteger) ? button : null;
    } catch {
        return null;
    }
}

function judge(answer: Answer, here: { x: number } | null) {
    const end = answer.finished
        ? 'Course terminée. Le serveur vient de la rejouer : il enregistrerait 100 %.'
        : `La course s’arrête à ${percent(answer.percentage)}. C’est ce que le serveur enregistrerait, quoi qu’annonce le navigateur.`;
    if (!here) return end;
    return here.x === answer.x
        ? `${end} Ton navigateur arrive au même endroit, au dernier chiffre : x\u00a0=\u00a0${here.x}.`
        : `${end} Ton navigateur, lui, arrive à x\u00a0=\u00a0${here.x}.`;
}

function refuse(response: Response) {
    if (response.status === 429) {
        const wait = response.headers.get('Retry-After');
        return `Doucement : 30 envois par minute au plus.${wait ? ` Réessaie dans ${wait} s.` : ''}`;
    }
    return response.status === 400
        ? 'Refusé : le serveur ne connaît pas cette course, ou ne sait pas lire la demande.'
        : 'Le serveur n’a pas pu répondre. Réessaie dans un instant.';
}

export class Bench {
    readonly #root: HTMLElement;
    readonly #request: HTMLTextAreaElement;
    readonly #examples: readonly HTMLButtonElement[];
    readonly #send: HTMLButtonElement;
    #level: LevelData | null = null;
    #attempt: Attempt | null = null;

    constructor(root: HTMLElement) {
        this.#root = root;
        this.#request = find<HTMLTextAreaElement>(root, 'textarea');
        this.#send = find<HTMLButtonElement>(root, '[data-send]');
        this.#examples = [...root.querySelectorAll<HTMLButtonElement>('[data-example]')];
        for (const button of this.#examples) button.addEventListener('click', () => this.#pick(button));
        this.#request.addEventListener('input', () => {
            this.#press(null);
            this.#preview();
        });
        this.#send.addEventListener('click', () => void this.#ask());
    }

    open(level: LevelData, attempt: Attempt) {
        const first = !this.#level;
        this.#level = level;
        this.#attempt = attempt;
        this.#preview();
        // The page came with the first course: what the visitor has already written or asked stays.
        if (first) return;
        this.#pick(required(this.#examples[0], 'example'));
        this.#say('', '', '');
    }

    #pick(example: HTMLButtonElement) {
        if (!this.#level || !this.#attempt) return;
        const { button } = this.#attempt;
        const change = EXAMPLES[example.dataset['example'] ?? '']?.(button);
        this.#request.value = writeRequest({ levelId: this.#level.id, button, ...change });
        this.#press(example);
        this.#preview();
    }

    #press(pressed: HTMLButtonElement | null) {
        for (const button of this.#examples) button.setAttribute('aria-pressed', String(button === pressed));
    }

    /** What a request gives in this browser. */
    #play(request: string) {
        const button = this.#level && readButton(request, this.#level.id);
        return button && this.#attempt ? replay({ ...this.#attempt, button }) : null;
    }

    #preview() {
        const run = this.#play(this.#request.value);
        const lane = find(this.#root, '[data-lane]');
        lane.toggleAttribute('hidden', !run);
        if (!run || !this.#level) return;
        find(lane, 'strong').textContent = percent(run.percentage);
        find<Element>(lane, 'svg').replaceWith(toElement(drawLane(this.#level, run)));
    }

    async #ask() {
        const request = this.#request.value;
        this.#send.disabled = true;
        try {
            const response = await fetch('/api/immersive/replays', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: request,
            });
            const text = await response.text();
            const verdict = response.ok ? judge(JSON.parse(text) as Answer, this.#play(request)) : refuse(response);
            this.#say(`${response.status} ${response.statusText}`.trim(), text, verdict);
        } catch {
            this.#say('', '', 'Pas de réponse : vérifie ta connexion, puis réessaie.');
        } finally {
            this.#send.disabled = false;
        }
    }

    #say(status: string, text: string, verdict: string) {
        find(this.#root, '[data-status]').textContent = status;
        find(this.#root, '[data-answer]').textContent = tidy(text);
        find(this.#root, '[data-verdict]').textContent = verdict;
    }
}

function tidy(text: string) {
    try {
        return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
        return text;
    }
}
