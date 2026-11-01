// Types du HUD géré en JS (runtime/HudView.ts et runtime/hudview/*). Types seulement.
import type { FlowView, StormView, CalloutView, BadgeView, HazardView, ChallengeRow } from '../HudModel.ts';

export type StoryItem =
    | { kind: 'card'; numeral: string; title: string; time: string; ms: number; text: string }
    | { kind: 'line'; text: string; ms: number };
export interface Story {
    queue: StoryItem[];
    active: StoryItem | null;
    until: number;
    memory: string | null;
    memoryUntil: number;
    beatUntil: number;
    beats: number;
    chapter: string | null;
    found: Map<string, Set<number>>;
    mask: number;
    pausedAt: number;
}
export interface StoryBeat {
    id?: string;
    kind?: string;
    text?: string;
    line?: string;
}
export interface StoryChapter {
    id: string;
    numeral?: string;
    title?: string;
    time?: string;
    memories?: number;
    beats?: readonly StoryBeat[];
    arrival?: string | null;
    ending?: boolean;
}
export type SavedMemories = (chapterId: string) => readonly boolean[] | null | undefined;
export interface StoryPayload {
    chapterId?: string | null;
    beat?: StoryBeat | string | null;
    arrival?: string;
    index?: number;
    text?: unknown;
    memories?: readonly boolean[];
    seconds?: number;
    memoryId?: string | number;
}
export interface LiveState {
    pending: string | null;
    priority: number;
    last: number;
    lastRoute: string | null;
    comboOpen: boolean;
    flow?: boolean;
    stormRise?: boolean;
}
export interface Hud {
    root: HTMLElement;
    refs: Record<string, HTMLElement>;
    format: Intl.NumberFormat;
    values: Record<string, unknown>;
    phase: string;
    layout: string;
    mode: string;
    bestCombo: number;
    summaryMeta: unknown;
    noticeUntil: number;
    pulse: boolean;
    comboPulse: boolean;
    badgePulse?: boolean;
    trickPulse?: boolean;
    live: LiveState;
    story: Story;
    storyShown: StoryItem | null | undefined;
    storyBeats: number;
    memoryShown: string | undefined;
    trap: ((event: KeyboardEvent) => void) | null;
    storyOff?: ((() => void) | undefined)[];
}
export type HudRenderModel = Readonly<{
    biome: string;
    distance: number;
    coins: number;
    score: number;
    speed: number;
    online: number;
    milestone: number;
    challenges: ChallengeRow[];
    masteryText: string;
    comboMultiplier: number;
    comboPoints: number;
    comboGrace: number;
    notice: string | null;
    noticeHidden: boolean;
    noticeUntil: number;
    noticePriority: number;
    routeHint: string | null;
    showControls: boolean;
    flowV: FlowView;
    stormV: StormView;
    callout: CalloutView;
    badge: BadgeView;
    hazard: HazardView;
    hazardY: number;
    air: boolean;
}>;
