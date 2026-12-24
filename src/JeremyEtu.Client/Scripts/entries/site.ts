// On every page.
import { keepIslandAlive } from '../site/island.ts';
import { showKeptPages, startServiceWorker } from '../site/offline.ts';
import { startThemeButton } from '../site/theme.ts';
import { startWeight } from '../site/weight.ts';

startThemeButton();
startWeight();
startServiceWorker();
keepIslandAlive();
void showKeptPages();
