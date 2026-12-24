// The film and the drawing of the home page.
import { startReel } from '../site/reel.ts';
import { startRelief } from '../site/relief/relief.ts';

const film = document.querySelector<HTMLElement>('[data-reel]');
if (film) startReel(film);
const drawing = document.querySelector<HTMLElement>('[data-relief]');
if (drawing) startRelief(drawing);
