// Gabarit DOM du HUD (une chaîne, écrite une fois dans `.journey-hud-root`) et
// le sélecteur d'indication de saut qui l'accompagne.

// One charge hint at a time (hold / toggle). `hidden` in the DOM, not only CSS:
// with a late or stale Journey.css both spans showed glued together right after
// Start (« …TOURNER EN L'AIRAPPUYER… », ArtDirection P5).
export function setJumpHint(controls: HTMLElement | null | undefined, mode: string | undefined) {
    if (!controls) return;
    const toggle = mode === 'toggle';
    for (const span of controls.children as HTMLCollectionOf<HTMLElement>) {
        span.hidden = span.classList.contains('hz-hint-toggle') ? !toggle : toggle;
    }
}

export const ICON = (name: string) =>
    `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;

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
export const TEMPLATE = `${SPRITE}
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
