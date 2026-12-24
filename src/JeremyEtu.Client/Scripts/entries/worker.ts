// Sent as /sw.js, with the revision of the site on its first line (Infrastructure/Http/ServiceWorker.cs).
import { startWorker } from '../site/worker.ts';
import type { WorkerScope } from '../site/worker.ts';

declare const REVISION: string;

startWorker(globalThis as unknown as WorkerScope, REVISION);
