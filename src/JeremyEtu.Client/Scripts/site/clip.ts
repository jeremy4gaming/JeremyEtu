// A short film of a game, without sound: it loads and plays only while somebody sees it.
import { find } from './find.ts';
import { moveWhileSeen } from './seen-loop.ts';

export function startClip(root: HTMLElement) {
    const film = find<HTMLVideoElement>(root, 'video');
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };

    const turn = (running: boolean) => {
        if (!running) {
            film.pause();
            return;
        }
        film.play().catch((error: unknown) => {
            // A battery saver refuses to start it: the picture stays, with its play button. Scrolled away while it
            // was loading, it starts again at the next pass.
            if (error instanceof DOMException && error.name === 'NotAllowedError') clip.setPaused(true);
        });
    };
    const clip = moveWhileSeen(root, { button: find<HTMLButtonElement>(root, 'button'), turn });
    clip.setPaused(matchMedia('(prefers-reduced-motion: reduce)').matches || connection?.saveData === true);
}
