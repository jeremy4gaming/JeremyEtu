// @ts-check
// JS-owned DOM HUD for Horizons (H2-007). Razor renders one empty, unconditional
// `.journey-hud-root`; everything inside it is created and updated here, so the
// in-run readout never crosses the Blazor circuit. Writes happen only when a
// value changes; bars animate through `transform` only (compositor).
// Leaf module: no gameplay imports. `state.hud` holds every node and cache.

/**
 * @typedef {import('./HudModel.js').FlowView} FlowView
 * @typedef {import('./HudModel.js').StormView} StormView
 * @typedef {import('./HudModel.js').CalloutView} CalloutView
 * @typedef {import('./HudModel.js').BadgeView} BadgeView
 * @typedef {import('./HudModel.js').HazardView} HazardView
 * @typedef {import('./HudModel.js').ChallengeRow} ChallengeRow
 * @typedef {{ kind: 'card', numeral: string, title: string, time: string, ms: number, text: string } | { kind: 'line', text: string, ms: number }} StoryItem
 * @typedef {{ queue: StoryItem[], active: StoryItem | null, until: number, memory: string | null, memoryUntil: number, beatUntil: number, beats: number, chapter: string | null, found: Map<string, Set<number>>, mask: number, pausedAt: number }} Story
 * @typedef {{ id?: string, kind?: string, text?: string, line?: string }} StoryBeat
 * @typedef {{ id: string, numeral?: string, title?: string, time?: string, memories?: number, beats?: readonly StoryBeat[], arrival?: string, ending?: boolean }} StoryChapter
 * @typedef {(chapterId: string) => readonly boolean[] | null | undefined} SavedMemories
 * @typedef {{ chapterId?: string, beat?: StoryBeat | string | null, arrival?: string, index?: number, text?: unknown }} StoryPayload
 * @typedef {{ pending: string | null, priority: number, last: number, lastRoute: string | null, comboOpen: boolean, flow?: boolean, stormRise?: boolean }} LiveState
 * @typedef {object} Hud
 * @property {HTMLElement} root
 * @property {Record<string, HTMLElement>} refs
 * @property {Intl.NumberFormat} format
 * @property {Record<string, unknown>} values
 * @property {string} phase
 * @property {string} layout
 * @property {string} mode
 * @property {number} bestCombo
 * @property {unknown} summaryMeta
 * @property {number} noticeUntil
 * @property {boolean} pulse
 * @property {boolean} comboPulse
 * @property {boolean} [badgePulse]
 * @property {boolean} [trickPulse]
 * @property {LiveState} live
 * @property {Story} story
 * @property {StoryItem | null | undefined} storyShown
 * @property {number} storyBeats
 * @property {string | undefined} memoryShown
 * @property {((event: KeyboardEvent) => void) | null} trap
 * @property {(((() => void) | undefined)[])} [storyOff]
 * @typedef {Readonly<{ biome: string, distance: number, coins: number, score: number, speed: number, online: number, milestone: number, challenges: ChallengeRow[], masteryText: string, comboMultiplier: number, comboPoints: number, comboGrace: number, notice: string | null, noticeHidden: boolean, noticeUntil: number, noticePriority: number, routeHint: string | null, showControls: boolean, flowV: FlowView, stormV: StormView, callout: CalloutView, badge: BadgeView, hazard: HazardView, hazardY: number, air: boolean }>} HudRenderModel
 */

// One charge hint at a time (hold / toggle). `hidden` in the DOM, not only CSS:
// with a late or stale Journey.css both spans showed glued together right after
// Start (« …TOURNER EN L'AIRAPPUYER… », ArtDirection P5).
/**
 * @param {HTMLElement | null | undefined} controls
 * @param {string | undefined} mode
 */
export function setJumpHint(controls, mode) {
    if (!controls) return;
    const toggle = mode === 'toggle';
    for (const span of /** @type {HTMLCollectionOf<HTMLElement>} */ (controls.children)) {
        span.hidden = span.classList.contains('hz-hint-toggle') ? !toggle : toggle;
    }
}

/** @param {string} name */
const ICON = name => `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;

// Flow V4 icons used only by the HUD (the Razor sprite holds the shared ones).
const SPRITE = `<svg class="journey-icon-sprite" aria-hidden="true" focusable="false">
  <symbol id="hz-i-chasm" viewBox="0 0 24 24"><path d="M2 9h7l1.5 9M22 9h-7l-1.5 9" /><path d="M10.5 18h3" /></symbol>
  <symbol id="hz-i-rock" viewBox="0 0 24 24"><path d="M3 19l4-8 4 2 3-6 7 12z" /></symbol>
  <symbol id="hz-i-storm" viewBox="0 0 24 24"><path d="M3 8h10a3 3 0 1 0-3-3" /><path d="M3 13h15a3 3 0 1 1-3 3" /><path d="M3 18h6" /></symbol>
  <symbol id="hz-i-flow" viewBox="0 0 24 24"><path d="M3 15c3-6 6-6 9 0s6 6 9 0" /><path d="M3 10c3-6 6-6 9 0" /></symbol>
</svg>`;

// Horizons 3.0 Flow V4 (UiAgent) DOM. Stable hooks (tests, QA, other agents):
//   #hz-score (big score, Libre)             #hz-combo[data-live=on|off] (×M, pending, grace line)
//   #hz-flow[data-active=on|off][data-level=0..3][data-ready] › .hz-flow-bar i (--hz-v = bar 0..1),
//       .hz-flow-label « Flow II », .hz-flow-time « 6 s » (Libre only)
//   #hz-storm[data-warn=0..3][data-rise=on|off] (hidden until storm.active; root data-storm=on|off)
//       › .hz-storm-bar i (--hz-v = danger), .hz-storm-pips (warn count, shape),
//       .hz-storm-label « Dernière chance », .hz-storm-text « 42 m »; .hz-storm-edge = left-edge glow
//   #hz-trick[data-on] (single trick callout) › .hz-trick-badge[data-kind=perfect|close] « Parfait » / « Au ras ! »,
//       .hz-trick-name « Double salto arrière saisi », .hz-trick-points « +1 300 ×3 », .hz-trick-tags span ×3
//   #hz-challenges › li[data-done] ×3 (label, count; fallback = the three run challenges)
//   #hz-hazard[data-kind=gap|rock|pillar] (right-edge telegraph, translateY = rider height)
// Layout zones (Journey.css, breakpoints = Camera.layoutClass): zone A = score
// cluster (top-left), zone B = notices / route (top-right, or under zone A in
// portrait), callout = right of the look-ahead (landscape) or bottom band (tall).
const TEMPLATE = `${SPRITE}
<div class="hz-hud" aria-hidden="true">
  <div class="hz-storm-edge" data-ref="stormEdge"></div>
  <div class="hz-zone-a">
    <div class="hz-biome" data-ref="biome"></div>
    <div class="hz-extra">
      <span class="hz-online" title="Voyageurs en route">${ICON('person')}<b data-ref="online">1</b></span>
    </div>
    <div class="hz-score" id="hz-score" title="Points"><b data-ref="score">0</b><small>points</small></div>
    <div class="hz-status">
      <span class="hz-distance"><b data-ref="distance">0</b><small>m</small></span>
      <span class="hz-stat" title="Éclats">${ICON('shard')}<b data-ref="coins">0</b><small>éclats</small></span>
      <span class="hz-speed" title="Vitesse"><b data-ref="speed">0</b><small>m/s</small></span>
    </div>
    <div class="hz-combo" id="hz-combo" data-ref="combo" data-live="off">
      <strong data-ref="comboMult">×1</strong>
      <span class="hz-combo-points" data-ref="comboPoints"></span>
      <span class="hz-grace"><i data-ref="grace"></i></span>
    </div>
    <div class="hz-flow" id="hz-flow" data-ref="flow" data-active="off" data-level="0" hidden>
      <span class="hz-flow-label">${ICON('flow')}<span data-ref="flowLabel">Flow</span></span>
      <span class="hz-flow-bar"><i data-ref="flowFill"></i></span>
      <span class="hz-flow-time" data-ref="flowTime"></span>
    </div>
    <div class="hz-progress" title="Prochain jalon"><i data-ref="progress"></i></div>
    <div class="hz-meta">
      <span class="hz-mastery"><span class="hz-dots"><i data-ref="m0"></i><i data-ref="m1"></i><i data-ref="m2"></i></span><span data-ref="masteryText"></span></span>
    </div>
    <ol class="hz-challenges" id="hz-challenges" data-ref="challenges">
      <li data-ref="c0" data-done="off"><i class="hz-check"></i><span data-ref="c0Label"></span><b data-ref="c0Count"></b></li>
      <li data-ref="c1" data-done="off"><i class="hz-check"></i><span data-ref="c1Label"></span><b data-ref="c1Count"></b></li>
      <li data-ref="c2" data-done="off"><i class="hz-check"></i><span data-ref="c2Label"></span><b data-ref="c2Count"></b></li>
    </ol>
    <div class="hz-memories" title="Souvenirs du chapitre"><i data-ref="s0"></i><i data-ref="s1"></i><i data-ref="s2"></i></div>
  </div>
  <div class="hz-storm" id="hz-storm" data-ref="storm" data-warn="0" hidden>
    <span class="hz-storm-bar"><i data-ref="stormFill"></i></span>
    <span class="hz-storm-read">
      <span class="hz-storm-pips" aria-hidden="true"><i></i><i></i><i></i></span>
      ${ICON('storm')}<span class="hz-storm-label" data-ref="stormLabel">Tempête</span>
      <span class="hz-storm-text" data-ref="stormText"></span>
    </span>
  </div>
  <div class="hz-beat" data-ref="beat"></div>
  <div class="hz-zone-b">
    <div class="hz-card" data-ref="card" hidden>
      <span class="hz-card-numeral" data-ref="cardNumeral"></span>
      <strong data-ref="cardTitle"></strong>
      <span class="hz-card-line"><i></i></span>
      <small data-ref="cardTime"></small>
    </div>
    <p class="hz-caption" data-ref="caption" hidden></p>
    <div class="hz-memory" data-ref="memory" hidden>${ICON('shard')}<span data-ref="memoryText"></span></div>
    <div class="hz-notice" data-ref="notice" hidden></div>
    <div class="hz-route" data-ref="route" hidden>${ICON('fork')}<span data-ref="routeText"></span></div>
  </div>
  <div class="hz-trick" id="hz-trick" data-ref="trick" data-on="off">
    <span class="hz-trick-badge" data-ref="badge" hidden><b data-ref="badgeText"></b><small data-ref="badgeDetail"></small></span>
    <strong class="hz-trick-name" data-ref="trickName"></strong>
    <span class="hz-trick-points" data-ref="trickPoints"></span>
    <span class="hz-trick-tags"><span data-ref="tag0" hidden></span><span data-ref="tag1" hidden></span><span data-ref="tag2" hidden></span></span>
  </div>
  <div class="hz-hazard" id="hz-hazard" data-ref="hazard" data-kind="gap" hidden>
    <svg class="hz-icon" aria-hidden="true" focusable="false"><use data-ref="hazardIcon" href="#hz-i-chasm"></use></svg>
    <span><b data-ref="hazardLabel"></b><small data-ref="hazardDistance"></small></span>
    <i class="hz-hazard-arrow"></i>
  </div>
  <div class="hz-controls" data-ref="controls"><span class="hz-hint-hold">Maintenir en descente · relâcher au sommet · tourner en l'air</span><span class="hz-hint-toggle" hidden>Appuyer pour plonger · appuyer au sommet · en l'air, appuyer pour tourner</span></div>
</div>
<div class="hz-live" data-ref="live" role="status" aria-live="polite" aria-atomic="true"></div>
<button type="button" class="journey-touch" data-ref="touch" tabindex="-1"
  aria-label="Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s'envoler, maintenir en l'air pour tourner">${ICON('jump')}<span class="hz-touch-word"><span class="hz-touch-idle">Sauter</span><span class="hz-touch-hold">Plonger</span><span class="hz-touch-air">Figure</span></span></button>`;

const LIVE_INTERVAL = 1500; // ms between polite announcements (R6)

/**
 * @param {Pick<import('./Settings.js').SettingsRuntime, 'settings'>} state
 * @param {HTMLElement | null | undefined} root
 * @returns {Hud | null}
 */
export function mountHudView(state, root) {
    if (!root) return null;
    root.innerHTML = TEMPLATE;
    /** @type {Record<string, HTMLElement>} */
    const refs = {};
    for (const node of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('[data-ref]'))) refs[/** @type {string} */ (node.dataset.ref)] = node;
    /** @type {Hud} */
    const hud = {
        root, refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        phase: '', layout: '', mode: '', bestCombo: 0, summaryMeta: null,
        noticeUntil: 0, pulse: false, comboPulse: false,
        live: { pending: null, priority: 0, last: 0, lastRoute: null, comboOpen: false },
        story: createStory(), storyShown: null, storyBeats: 0, memoryShown: '',
        trap: null
    };
    root.dataset.phase = 'idle';
    root.dataset.callout = 'off';
    root.dataset.touch = state.settings?.touchButton ?? 'right';
    // Toggle charge (R4): Settings.applySettings rewrites the label and hint on change.
    setJumpHint(refs.controls, state.settings?.jumpMode);
    if (state.settings?.jumpMode === 'toggle') {
        refs.touch?.setAttribute('aria-label', 'Sauter : toucher pour charger, toucher encore pour sauter ; en l\'air, toucher pour tourner, toucher encore pour arrêter');
    }
    // Tab stays inside an open modal dialog (pause card); rare event, one listener.
    const scope = root.parentElement;
    hud.trap = event => {
        if (event.key !== 'Tab') return;
        const dialog = scope?.querySelector('[aria-modal="true"]');
        if (!dialog) return;
        const focusable = [.../** @type {NodeListOf<HTMLElement>} */ (dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'))]
            .filter(element => element.offsetParent !== null);
        if (focusable.length === 0) { event.preventDefault(); return; }
        const first = focusable[0], last = focusable[focusable.length - 1];
        const inside = dialog.contains(document.activeElement);
        if (event.shiftKey && (document.activeElement === first || !inside)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !inside)) { event.preventDefault(); first.focus(); }
    };
    scope?.addEventListener('keydown', hud.trap);
    return hud;
}

/** @param {Hud | null | undefined} hud */
export function unmountHudView(hud) {
    if (!hud) return;
    if (hud.trap) hud.root.parentElement?.removeEventListener('keydown', hud.trap);
    hud.root.replaceChildren();
    delete hud.root.dataset.phase;
    delete hud.root.dataset.mode;
    delete hud.root.dataset.story;
    delete hud.root.dataset.beat;
    delete hud.root.dataset.callout;
    delete hud.root.dataset.flow;
    delete hud.root.dataset.slot;
    delete hud.root.dataset.storm;
}

// Text/attribute writers: DOM is touched only when the cached value differs.
/**
 * @param {Hud} hud
 * @param {string} key
 * @param {string} value
 */
function text(hud, key, value) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    hud.refs[key].textContent = value;
}

/**
 * @param {Hud} hud
 * @param {string} key
 * @param {number} value
 */
function number(hud, key, value) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    hud.refs[key].textContent = hud.format.format(value);
}

/**
 * @param {Hud} hud
 * @param {string} key
 * @param {boolean} visible
 */
function shown(hud, key, visible) {
    const cacheKey = `${key}:shown`;
    if (hud.values[cacheKey] === visible) return;
    hud.values[cacheKey] = visible;
    hud.refs[key].hidden = !visible;
}

/**
 * @param {Hud} hud
 * @param {string} key
 * @param {string} name
 * @param {string} value
 */
function data(hud, key, name, value) {
    const cacheKey = `${key}:${name}`;
    if (hud.values[cacheKey] === value) return;
    hud.values[cacheKey] = value;
    hud.refs[key].dataset[name] = value;
}

/**
 * @param {Hud} hud
 * @param {string} key
 * @param {number} value
 */
function scaleX(hud, key, value) {
    const rounded = Math.round(value * 1000) / 1000;
    const previous = /** @type {number | undefined} */ (hud.values[key]);
    if (previous === rounded) return;
    hud.values[key] = rounded;
    const node = hud.refs[key];
    // Refills jump; drains glide over the ~210 ms HUD cadence.
    node.classList.toggle('snap', previous === undefined || rounded > previous);
    node.style.transform = `scaleX(${rounded})`;
}

/**
 * @param {Hud} hud
 * @param {string} phase
 * @param {number} [now]
 */
export function setPhase(hud, phase, now = 0) {
    if (hud.phase === phase) return;
    const previous = hud.phase;
    hud.phase = phase;
    hud.root.dataset.phase = phase;
    // Story timers stop while paused (a caption is never "missed" behind the pause card).
    if (phase === 'paused' && previous === 'playing') storyPause(hud.story, now);
    else if (phase === 'playing' && previous === 'paused') storyResume(hud.story, now);
    if (phase !== 'playing') {
        hud.live.pending = null;
        hud.live.comboOpen = false;
        hud.live.lastRoute = null;
    }
}

// ---------------------------------------------------------------- story layer
// Voyage narration (contracts-r2b.md): at most one line per chapter at arrival,
// wordless beats (a soft light, no text, unless a beat carries its own `text`),
// a chapter title card when a chapter begins, and a memory cue with its count.
// Pure scheduling below (Node-tested); HudView renders it at the HUD cadence.
// Lines and cards share one queue in zone B (caption > reward notice > route
// hint, presentation.md §3.6): they never stack, and a card waits for the
// arrival line before it.
export const STORY_MS = Object.freeze({ line: 4200, card: 2800, memory: 2600, beat: 1800 });

/** @returns {Story} */
export function createStory() {
    return { queue: [], active: null, until: 0, memory: null, memoryUntil: 0, beatUntil: 0, beats: 0,
        chapter: null, found: new Map(), mask: 0, pausedAt: 0 };
}

/** @param {Story} story */
export function resetStory(story) {
    story.queue.length = 0;
    story.active = null;
    story.until = story.memoryUntil = story.beatUntil = story.pausedAt = 0;
    story.memory = null;
    story.chapter = null;
    story.found.clear();
    story.mask = 0;
}

/**
 * @param {Story} story
 * @param {StoryItem} item
 */
function enqueue(story, item) {
    // Bounded: a burst of events (debug skips) never builds a backlog of cards.
    if (story.queue.length >= 3) story.queue.shift();
    story.queue.push(item);
}

/**
 * @param {StoryChapter} chapter
 * @returns {StoryItem}
 */
export function chapterCard(chapter) {
    return { kind: 'card', numeral: chapter.numeral ?? '', title: chapter.title ?? '', time: chapter.time ?? '', ms: STORY_MS.card,
        text: `Chapitre ${chapter.numeral ?? ''} · ${chapter.title ?? ''}${chapter.time ? ` · ${chapter.time}` : ''}` };
}

// Beat payloads may carry the beat object or its id / kind; text is optional.
/**
 * @param {StoryChapter | null | undefined} chapter
 * @param {StoryBeat | string | null | undefined} beat
 * @param {StoryPayload | null | undefined} [payload]
 */
export function beatText(chapter, beat, payload) {
    const entry = beat && typeof beat === 'object' ? beat
        : chapter?.beats?.find(b => b.id === beat || b.kind === beat) ?? null;
    const text = entry?.text ?? entry?.line ?? payload?.text ?? null;
    return typeof text === 'string' && text.trim() ? text.trim() : null;
}

/**
 * @param {Story} story
 * @param {StoryChapter | null | undefined} chapter
 * @param {readonly boolean[] | null | undefined} saved
 */
function memoryMask(story, chapter, saved) {
    const total = Math.max(0, Math.min(3, chapter?.memories ?? 3));
    const set = chapter ? story.found.get(chapter.id) : undefined;
    let mask = 0;
    for (let i = 0; i < total; i++) if (saved?.[i] === true || set?.has(i)) mask |= 1 << i;
    return mask;
}

/** @param {number} mask */
const popcount = mask => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);

// A chapter begins (run start or next segment): title card + memory dots.
// `saved(chapterId)` → the saved memory slots (bool[]) or null.
/**
 * @param {Story} story
 * @param {StoryChapter | null | undefined} chapter
 * @param {SavedMemories | null} [saved]
 * @param {boolean} [card]
 */
export function storyEnterChapter(story, chapter, saved = null, card = true) {
    if (!chapter) return;
    story.chapter = chapter.id;
    story.mask = memoryMask(story, chapter, saved?.(chapter.id));
    if (card) enqueue(story, chapterCard(chapter));
}

// Bus events → story state. Discrete and cheap (no DOM): safe inside step().
/**
 * @param {Story} story
 * @param {string} type
 * @param {StoryPayload | null | undefined} payload
 * @param {number} now
 * @param {readonly StoryChapter[]} chapters
 * @param {SavedMemories | null} [saved]
 */
export function storyEvent(story, type, payload, now, chapters, saved = null) {
    /** @param {string | undefined} id */
    const find = id => chapters.find(c => c.id === id) ?? null;
    switch (type) {
        case 'chapter:beat': {
            const chapter = find(payload?.chapterId);
            story.beatUntil = now + STORY_MS.beat;
            story.beats++;
            const text = beatText(chapter, payload?.beat, payload);
            if (text) enqueue(story, { kind: 'line', text, ms: STORY_MS.line });
            return true;
        }
        case 'chapter:end': {
            const index = chapters.findIndex(c => c.id === payload?.chapterId);
            const chapter = chapters[index];
            if (!chapter) return false;
            const line = typeof payload?.arrival === 'string' ? payload.arrival : chapter.arrival;
            if (line) enqueue(story, { kind: 'line', text: line, ms: STORY_MS.line + 600 });
            const next = chapter.ending ? null : chapters[index + 1] ?? null;
            if (next) storyEnterChapter(story, next, saved);
            return true;
        }
        case 'memory:found': {
            const chapter = find(payload?.chapterId);
            const index = payload?.index;
            if (!chapter || typeof index !== 'number' || !Number.isInteger(index)) return false;
            let set = story.found.get(chapter.id);
            if (!set) story.found.set(chapter.id, set = new Set());
            set.add(index);
            const mask = memoryMask(story, chapter, saved?.(chapter.id));
            if (chapter.id === story.chapter || story.chapter === null) { story.chapter = chapter.id; story.mask = mask; }
            story.memory = `Souvenir ${popcount(mask)}/${Math.min(3, chapter.memories ?? 3)}`;
            story.memoryUntil = now + STORY_MS.memory;
            return true;
        }
        default:
            return false;
    }
}

// Advances the queue; returns the active line/card (or null).
/**
 * @param {Story} story
 * @param {number} now
 */
export function storyTick(story, now) {
    if (story.pausedAt) return story.active;
    if (story.active && now >= story.until) story.active = null;
    if (!story.active && story.queue.length) {
        const next = story.queue.shift() ?? null;
        story.active = next;
        if (next) story.until = now + next.ms;
    }
    if (story.memory && now >= story.memoryUntil) story.memory = null;
    return story.active;
}

/**
 * @param {Story} story
 * @param {number} now
 */
export function storyPause(story, now) {
    if (!story.pausedAt) story.pausedAt = now || 1;
}

/**
 * @param {Story} story
 * @param {number} now
 */
export function storyResume(story, now) {
    if (!story.pausedAt) return;
    const delta = Math.max(0, now - story.pausedAt);
    story.pausedAt = 0;
    if (story.active) story.until += delta;
    if (story.memory) story.memoryUntil += delta;
    if (story.beatUntil) story.beatUntil += delta;
}

// Story layer writer (Voyage only), at the HUD cadence; writes on change only.
/**
 * @param {Hud} hud
 * @param {number} now
 */
export function renderStory(hud, now) {
    const story = hud.story;
    const active = storyTick(story, now);
    if (hud.storyShown !== active) {
        hud.storyShown = active;
        const card = active?.kind === 'card', line = active?.kind === 'line';
        if (card) {
            hud.refs.cardNumeral.textContent = active.numeral ? `Chapitre ${active.numeral}` : '';
            hud.refs.cardTitle.textContent = active.title;
            hud.refs.cardTime.textContent = active.time;
        }
        if (line) hud.refs.caption.textContent = active.text;
        hud.refs.card.hidden = !card;
        hud.refs.caption.hidden = !line;
        hud.root.dataset.story = card ? 'card' : line ? 'line' : 'none';
        if (active) queueLive(hud, active.text, 2);
    }
    const memory = story.memory ?? '';
    if (hud.memoryShown !== memory) {
        hud.memoryShown = memory;
        hud.refs.memory.hidden = !memory;
        if (memory) {
            hud.refs.memoryText.textContent = memory;
            const node = hud.refs.memory;
            node.className = node.className === 'hz-memory in-a' ? 'hz-memory in-b' : 'hz-memory in-a';
            queueLive(hud, memory, 2);
        }
    }
    for (let index = 0; index < 3; index++) {
        const key = `s${index}`, done = (story.mask & (1 << index)) !== 0;
        if (hud.values[key] !== done) { hud.values[key] = done; hud.refs[key].classList.toggle('done', done); }
    }
    // Wordless beat: a soft light breathes across the sky (restarted per beat);
    // data-beat also warms the chapter thread (the reduced-motion cue).
    if (hud.storyBeats !== story.beats) {
        hud.storyBeats = story.beats;
        const beat = hud.refs.beat;
        beat.className = beat.className === 'hz-beat glow-a' ? 'hz-beat glow-b' : 'hz-beat glow-a';
    }
    const glowing = !story.pausedAt && now < story.beatUntil;
    if (hud.values.beatOn !== glowing) {
        hud.values.beatOn = glowing;
        if (glowing) hud.root.dataset.beat = 'on'; else delete hud.root.dataset.beat;
    }
}

// Clears the rendered story (new run, other modes).
/** @param {Hud} hud */
export function clearStory(hud) {
    resetStory(hud.story);
    hud.storyShown = undefined;
    hud.memoryShown = undefined;
    hud.storyBeats = hud.story.beats;
    const refs = hud.refs;
    refs.card.hidden = refs.caption.hidden = refs.memory.hidden = true;
    refs.beat.className = 'hz-beat';
    hud.root.dataset.story = 'none';
    delete hud.root.dataset.beat;
    for (let index = 0; index < 3; index++) { hud.values[`s${index}`] = false; refs[`s${index}`].classList.remove('done'); }
}

// 'libre' | 'zen' | 'voyage'. Zen hides every number (distance, shards,
// score, speed, combo, challenges) through CSS; the biome name and the horizon
// progress line stay (vision.md: Zen = no score, no objectives).
/**
 * @param {Hud} hud
 * @param {string} mode
 */
export function setMode(hud, mode) {
    if (hud.mode === mode) return;
    hud.mode = mode;
    hud.root.dataset.mode = mode;
}

/**
 * @param {Hud} hud
 * @param {string} layout
 */
export function setLayout(hud, layout) {
    if (hud.layout === layout) return;
    hud.layout = layout;
    hud.root.dataset.layout = layout;
}

// Queue a polite announcement; at most one is spoken every LIVE_INTERVAL ms
// (flushed by the ~5 Hz HUD update). A queued message is replaced only by one
// of equal or higher priority (0 pickups, 1 route hints/combo, 2 results).
/**
 * @param {Hud} hud
 * @param {string} message
 * @param {number} [priority]
 */
export function queueLive(hud, message, priority = 0) {
    if (hud.live.pending !== null && priority < hud.live.priority) return;
    hud.live.pending = message;
    hud.live.priority = priority;
}

/**
 * @param {Hud} hud
 * @param {number} now
 */
export function flushLive(hud, now) {
    if (hud.live.pending === null || now - hud.live.last < LIVE_INTERVAL) return;
    // Replacing the text node (not appending) keeps the region small; the
    // region itself stays in the DOM so every change is announced.
    hud.refs.live.textContent = hud.live.pending;
    hud.live.pending = null;
    hud.live.last = now;
}

// Custom property writer (gauges: the CSS turns --hz-v into scaleX / scaleY per
// layout, so one value serves the vertical and the horizontal storm meter).
/**
 * @param {Hud} hud
 * @param {string} key
 * @param {number} value
 */
function gauge(hud, key, value) {
    const rounded = Math.round(value * 1000) / 1000;
    const previous = /** @type {number | undefined} */ (hud.values[key]);
    if (previous === rounded) return;
    hud.values[key] = rounded;
    const node = hud.refs[key];
    // Refills jump; drains glide over the ~210 ms HUD cadence.
    node.classList.toggle('snap', previous === undefined || rounded > previous);
    node.style.setProperty('--hz-v', String(rounded));
}

/**
 * @param {Hud} hud
 * @param {string} key
 * @param {string} name
 * @param {boolean} on
 */
function flag(hud, key, name, on) {
    data(hud, key, name, on ? 'on' : 'off');
}

// model: plain numbers/strings assembled by Hud.js (no allocation here beyond
// the strings that actually changed).
/**
 * @param {Hud} hud
 * @param {HudRenderModel} model
 * @param {number} now
 */
export function renderHud(hud, model, now) {
    text(hud, 'biome', model.biome);
    number(hud, 'distance', model.distance);
    number(hud, 'coins', model.coins);
    number(hud, 'score', model.score);
    number(hud, 'speed', model.speed);
    number(hud, 'online', model.online);
    scaleX(hud, 'progress', model.milestone);
    renderChallenges(hud, model);

    // Combo pill (zone A, under the score): multiplier, points at stake and the
    // grounded grace line. data-live keeps its row reserved on desktop (no shift).
    const comboLive = model.comboMultiplier > 0;
    flag(hud, 'combo', 'live', comboLive);
    if (comboLive) {
        if (hud.values.comboMult !== model.comboMultiplier) {
            hud.values.comboMult = model.comboMultiplier;
            hud.refs.comboMult.textContent = `×${model.comboMultiplier}`;
            hud.comboPulse = !hud.comboPulse;
            hud.refs.comboMult.className = hud.comboPulse ? 'step-a' : 'step-b';
        }
        const points = model.comboPoints > 0 ? `+${hud.format.format(model.comboPoints)} en jeu` : 'combo';
        text(hud, 'comboPoints', points);
        scaleX(hud, 'grace', model.comboGrace);
        const closing = model.comboGrace <= 0.35;
        if (hud.values.closing !== closing) { hud.values.closing = closing; hud.refs.combo.classList.toggle('closing', closing); }
        if (!hud.live.comboOpen && hud.mode !== 'zen') { hud.live.comboOpen = true; queueLive(hud, `Combo ×${model.comboMultiplier}`, 1); }
    } else {
        hud.values.comboMult = 0;
        hud.values.grace = undefined;
        hud.live.comboOpen = false;
    }

    // Notice: a new message (or the same message re-announced) restarts the entry
    // animation. Flow V4: a notice the trick callout or the style badge already
    // shows is hidden (one place on screen) but still spoken.
    const noticeOn = model.notice !== null;
    shown(hud, 'notice', noticeOn && !model.noticeHidden);
    if (noticeOn && hud.noticeUntil !== model.noticeUntil) {
        hud.noticeUntil = model.noticeUntil;
        text(hud, 'notice', model.notice);
        hud.pulse = !hud.pulse;
        hud.refs.notice.className = `hz-notice ${hud.pulse ? 'in-a' : 'in-b'}`;
        queueLive(hud, model.notice, model.noticePriority);
    }

    const routeOn = model.routeHint !== null;
    shown(hud, 'route', routeOn);
    if (routeOn) text(hud, 'routeText', model.routeHint);
    if (model.routeHint !== hud.live.lastRoute) {
        hud.live.lastRoute = model.routeHint;
        if (routeOn) queueLive(hud, model.routeHint, 1);
    }
    // Layouts with a single event slot (compact) read this: the route hint (a
    // decision) beats pickup notices; landing results and milestones beat the hint.
    const visibleNotice = noticeOn && !model.noticeHidden;
    const slot = visibleNotice && routeOn ? (model.noticePriority >= 1 ? 'notice' : 'route') : 'both';
    if (hud.values.slot !== slot) { hud.values.slot = slot; hud.root.dataset.slot = slot; }
    shown(hud, 'controls', model.showControls);

    renderFlow(hud, model.flowV);
    renderStorm(hud, model.stormV);
    renderCallout(hud, model.callout, model.badge);
    renderHazard(hud, model.hazard, model.hazardY);
    // Touch button word: « Sauter » / « Plonger » while held on the ground
    // (data-pressed, set synchronously by Input.js) / « Figure » in the air.
    flag(hud, 'touch', 'air', model.air);
    flushLive(hud, now);
}

// Flow gauge (zone A row): bar = gauge, or time left while active; level I–III.
/**
 * @param {Hud} hud
 * @param {FlowView} flow
 */
function renderFlow(hud, flow) {
    shown(hud, 'flow', flow.on);
    const rootFlow = flow.active ? 'on' : 'off';
    if (hud.values.rootFlow !== rootFlow) { hud.values.rootFlow = rootFlow; hud.root.dataset.flow = rootFlow; }
    if (!flow.on) return;
    gauge(hud, 'flowFill', flow.bar);
    flag(hud, 'flow', 'active', flow.active);
    data(hud, 'flow', 'level', String(flow.level));
    flag(hud, 'flow', 'ready', flow.ready);
    text(hud, 'flowLabel', flow.label);
    text(hud, 'flowTime', flow.time);
    if (flow.active && !hud.live.flow) { hud.live.flow = true; queueLive(hud, flow.label, 1); }
    else if (!flow.active) hud.live.flow = false;
}

// Storm meter: bar (--hz-v = danger), pips = warn level (shape), word + metres;
// the left-edge glow follows the warn level (opacity only). V6 (ISS-038): hidden
// until the chase starts (storm.active); root data-storm=on|off frees the
// portrait strip; data-rise=on for STORM_RISE_S plays the entrance and the word
// « La tempête se lève » (also spoken once).
/**
 * @param {Hud} hud
 * @param {StormView} storm
 */
function renderStorm(hud, storm) {
    const visible = storm.on && storm.active !== false;
    shown(hud, 'storm', visible);
    const rootStorm = visible ? 'on' : 'off';
    if (hud.values.rootStorm !== rootStorm) { hud.values.rootStorm = rootStorm; hud.root.dataset.storm = rootStorm; }
    const warn = String(storm.warn);
    data(hud, 'stormEdge', 'warn', visible ? warn : '0');
    const rising = visible && storm.rising === true;
    flag(hud, 'stormEdge', 'rise', rising);
    if (!visible) { hud.live.stormRise = false; return; }
    flag(hud, 'storm', 'rise', rising);
    if (rising && !hud.live.stormRise) { hud.live.stormRise = true; queueLive(hud, storm.label, 1); }
    gauge(hud, 'stormFill', storm.danger);
    data(hud, 'storm', 'warn', warn);
    text(hud, 'stormLabel', storm.label);
    text(hud, 'stormText', `${hud.format.format(storm.gap)} m`);
}

// Single trick callout: badge (« Parfait » / « Au ras ! »), name, points, tags.
// Each new key restarts its pop (class swap, like the notice).
/**
 * @param {Hud} hud
 * @param {CalloutView} callout
 * @param {BadgeView} badge
 */
function renderCallout(hud, callout, badge) {
    const on = callout.on || badge.on;
    flag(hud, 'trick', 'on', on);
    if (hud.root.dataset.callout !== (on ? 'on' : 'off')) hud.root.dataset.callout = on ? 'on' : 'off';
    shown(hud, 'badge', badge.on);
    if (badge.on && hud.values.badgeKey !== badge.key) {
        hud.values.badgeKey = badge.key;
        text(hud, 'badgeText', badge.text);
        text(hud, 'badgeDetail', badge.detail);
        hud.badgePulse = !hud.badgePulse;
        hud.refs.badge.className = `hz-trick-badge ${hud.badgePulse ? 'in-a' : 'in-b'}`;
        hud.refs.badge.dataset.kind = badge.kind;
    }
    const name = callout.on ? callout.name : '';
    if (!callout.on) {
        text(hud, 'trickName', '');
        text(hud, 'trickPoints', '');
        for (let i = 0; i < 3; i++) shown(hud, `tag${i}`, false);
        hud.values.trickKey = undefined;
        return;
    }
    text(hud, 'trickPoints', callout.points);
    for (let i = 0; i < 3; i++) {
        const tag = callout.tags[i];
        shown(hud, `tag${i}`, !!tag);
        if (tag) text(hud, `tag${i}`, tag);
    }
    if (hud.values.trickKey !== callout.key) {
        hud.values.trickKey = callout.key;
        text(hud, 'trickName', name);
        hud.trickPulse = !hud.trickPulse;
        hud.refs.trick.className = `hz-trick ${hud.trickPulse ? 'in-a' : 'in-b'}`;
    }
}

// Right-edge hazard marker: icon + word (+ metres in Libre), at rider height.
/** @type {Readonly<Record<string, string>>} */
const HAZARD_ICON = Object.freeze({ gap: '#hz-i-chasm', rock: '#hz-i-rock', pillar: '#hz-i-rock' });

/**
 * @param {Hud} hud
 * @param {HazardView} hazard
 * @param {number} y
 */
function renderHazard(hud, hazard, y) {
    shown(hud, 'hazard', hazard.on);
    if (!hazard.on) return;
    if (hud.values.hazardKind !== hazard.kind) {
        hud.values.hazardKind = hazard.kind;
        hud.refs.hazard.dataset.kind = hazard.kind;
        hud.refs.hazardIcon.setAttribute('href', HAZARD_ICON[hazard.kind] ?? HAZARD_ICON.gap);
    }
    text(hud, 'hazardLabel', hazard.label);
    text(hud, 'hazardDistance', hazard.distance);
    if (hud.values.hazardY !== y) {
        hud.values.hazardY = y;
        hud.refs.hazard.style.transform = `translate3d(0, ${y}px, 0)`;
    }
}

// Challenges: three rows (desktop list) and three dots (compact / portrait).
// A row that turns done plays the tick once (class, CSS animation).
/**
 * @param {Hud} hud
 * @param {HudRenderModel} model
 */
function renderChallenges(hud, model) {
    const rows = model.challenges;
    for (let index = 0; index < 3; index++) {
        const row = rows[index];
        const done = !!row?.on && row.done;
        const key = `m${index}`;
        if (hud.values[key] !== done) { hud.values[key] = done; hud.refs[key].classList.toggle('done', done); }
        const li = `c${index}`;
        shown(hud, li, !!row?.on);
        if (!row?.on) continue;
        text(hud, `${li}Label`, row.label);
        text(hud, `${li}Count`, row.count);
        const state = done ? 'on' : 'off';
        const previous = hud.values[`${li}:done`];
        if (previous !== state) {
            data(hud, li, 'done', state);
            // Tick only on a live transition (not when the HUD first fills).
            hud.refs[li].classList.toggle('tick', previous === 'off' && done);
        }
    }
    text(hud, 'masteryText', model.masteryText);
}
