// The way down the home page, and the films of the games.
import { startClip } from '../site/clip.ts';
import { startRelief } from '../site/relief/relief.ts';

const way = document.querySelector<HTMLElement>('[data-relief]');
if (way) startRelief(way);
for (const clip of document.querySelectorAll<HTMLElement>('[data-clip]')) startClip(clip);
