// Renders a song away from the page: its first bar takes a few milliseconds, the whole of it a second or two.
import { SAMPLE_RATE } from '../sound/engine.ts';
import { renderSong } from './renderer.ts';
import type { Song } from './song.ts';

addEventListener('message', ({ data: song }: MessageEvent<Song>) => {
    for (const { left, right } of renderSong(song, SAMPLE_RATE)) {
        postMessage({ left, right }, { transfer: [left.buffer, right.buffer] });
    }
    close();
});
