import { releaseVoice, retire } from './voices.ts';
import type { PreviewSession } from './session.ts';

// The ambient bed follows the score's setting: it is rebuilt only when that setting changes.
export function syncBed(s: PreviewSession) {
    if (!s.context || !s.graph || !s.playing || s.disposed) return;
    const key = `${s.score.ambient}:${s.score.ambientLevel ?? 1}`;
    if (s.bed && s.bedKey === key) return;
    if (s.bed) {
        retire(s, s.bed, 1.2);
        s.bed = null;
    }
    s.bedKey = key;
    s.bed = s.graph.kit.ambientBed(s.score.ambient, { when: s.context.currentTime, level: s.score.ambientLevel ?? 1 });
    const own = s.bed;
    own.anchor.onended = () => releaseVoice(s, own);
}

export function dropBed(s: PreviewSession, fade = 0.05) {
    if (!s.bed) return;
    retire(s, s.bed, fade);
    s.bed = null;
    s.bedKey = '';
}
