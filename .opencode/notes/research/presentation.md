# H2-004 — Premium presentation for Horizons (`/journey`)

Authors: UiAgent, with ArtDirectionAgent's perspective. Date: 2026-09-25.
Status: **design doc only, R0**. No code was changed. GameDirector must validate it (`.opencode/notes/vision.md`) before any implementation wave.

Inputs read:
- `.opencode/notes/{architecture,decisions,backlog,issues,progress}.md`
- `.opencode/notes/agents/{ui,art-direction,camera}.md`
- Client `Pages/Journey/Journey.razor`, `wwwroot/Css/Journey.css`, `Pages/Journey/Journey.razor.js` (read-only: lifecycle, HUD, camera, input)
- `Components/App.razor` (render mode, fonts)
- `wwwroot/journey-levels/*.json` (palettes)

Paths below are relative to `src/MudBlazorWebAppJeremyEtu.Client/` unless stated otherwise.

Dependencies on the other R0 docs, which are being written in parallel and which I have **not** read:
- `mechanics.md`: new controls affect remapping and the HUD.
- `progression-story.md`: chapters, unlocks, missions, narration text and Zen rules.
- `living-world.md`: weather and time of day for the title scene and photo mode.

This doc defines **UI contracts** (data shapes and screens). It does not define game rules. Where those docs disagree, their rules win and the screens adapt.

---

## 0. Audit of the current presentation (facts, with evidence)

### Facts from code

| # | Finding | Evidence |
| --- | --- | --- |
| A1 | The whole app runs **InteractiveServer**. The Journey page lives in the Client project, but every Razor event and every JS→.NET call is a SignalR/WebSocket round trip. | `Components/App.razor:20,24` (`@rendermode="InteractiveServer"`) |
| A2 | The HUD is pushed from JS to .NET every ≥210 ms when the payload changes (≈4.8 calls/s max). Each call has **16 positional args**, then `StateHasChanged` and a render batch back to the browser. The combo grace bar is quantized to 5 % so that updates can be skipped. | `Journey.razor.js:1117-1146` (`updateHud`), `:1224-1226` (210 ms gate); `Journey.razor:368-382` |
| A3 | The on-screen **SAUTER** button uses Blazor events (`@onpointerdown="Press"` → .NET → `InvokeVoidAsync("press")`). Press and release therefore each travel through the network twice. The button has no pointer capture, and `@onpointerleave="CancelInput"` cancels the jump if the finger drifts off it. A tap directly on the canvas uses JS listeners with `setPointerCapture`, so it has no such latency. | `Journey.razor:141`; `Journey.razor.js:204-221, 470-490` |
| A4 | Before `initialize`, the page makes 4 sequential `localStorage.getItem` interop calls and up to 4 `setVolume` calls, which is up to 8 round trips before the scene loads. | `Journey.razor:223-243` |
| A5 | Level cards appear only once `loadJourneyAssets()` (5 GLBs) has resolved, because `initialize` returns the list at the end. Until then the start card shows an empty level grid and a disabled button labelled « CHARGEMENT DU VOYAGE… ». There is no staged progress or stage name. | `Journey.razor.js:121-231`; `Journey.razor:114-130` |
| A6 | The portrait notice sits in a bottom strip 145 px above the bottom edge, and the rider shares that band. **ISS-023** measured it at [≈108–282, 660–700] on 390×844, over the rider's torso. | `Journey.css:116`; `issues.md` ISS-023 |
| A7 | HUD text `#fff8ea` relies on text-shadow alone. On bright horizon colours the contrast is **1.66:1** against dunes `skyBottom #f6b68a` and **1.89:1** against falaises `#f3a2a1`, so it fails WCAG 1.4.3. On the dark panel `#182b46` it reaches 13.5:1. | Computed (WCAG relative luminance) from the level JSON colours |
| A8 | Many labels are 7–10 px: the header subtitle is 7 px on mobile, HUD `small` 9 px, the route hint 10 px, the tip 10 px. Mobile header controls are 35×35 px, below the 44 px touch-target guidance. | `Journey.css:28,39,51,86,100,102` |
| A9 | Several glyphs come from font fallback (`✦ ↗ ● ♫ ♪ ⚙ ↑ ←`). Their rendering differs by OS, and ⚙ can render as colour emoji on iOS. | `Journey.razor:19,24-25,44,141` |
| A10 | The wordmark is written as `H O R I Z O N S` with literal spaces, so screen readers spell it out letter by letter. | `Journey.razor:22` |
| A11 | Accessibility gaps in overlays and live regions:<br>• The pause card has `role="dialog" aria-modal="true"`, but focus is not moved or trapped.<br>• The notice live region is inserted *with* its text (`@if`), which many assistive technologies do not announce.<br>• The combo pill is `role="status"` and changes up to 5×/s, which would be noisy.<br>• Level selection is shown by border colour only, with no `aria-pressed`.<br>• Mastery complete/remaining is shown by colour and opacity only. | `Journey.razor:48-83, 107-121` |
| A12 | During a run, **TERMINER** (end run, no confirmation) sits next to PAUSE. The header « ← JEREMY LAB » link and the sound/settings buttons stay clickable, so a stray tap can end or leave the run. | `Journey.razor:18-26, 137-143` |
| A13 | `.journey-touch` keeps `backdrop-filter: blur(12px)` over the WebGPU canvas for the whole run. Sound and level cards also use it. The cost has not been measured. | `Journey.css:29,77,87` |
| A14 | Fonts load from the Google Fonts CDN for the whole site (Archivo Black and Space Grotesk, both SIL OFL). | `Components/App.razor:13`, `wwwroot/index.html:12` |
| A15 | Camera: orthographic, view height 15 u (<700 px wide) or 18 u, forward lead 6 u (≤¼ of the view width on narrow views), speed-lag compensation in portrait, and a fixed preview pose at selection (x 9, y 7). There is no title, photo or results framing. | `Journey.razor.js:763-792, 306-308, 1163-1178` |
| A16 | `/journey?debug` exposes `snapshot()`, including `riderMargin` (world units), which can drive automated overlap checks. | `Journey.razor.js:44-63` |

### Computed rider screen position

Derived from the camera maths in A15: camera at z 32 looking at (x, y−1.4, −8), rider at z 1. The rider sits ≈2.9 u below the view centre while the camera y is unclamped. This was not re-verified by screenshot, except the portrait case, which matches ISS-023.

| Viewport | px/u | Rider y (unclamped) | Rider y (camera clamped low, e.g. arches lower route) | Rider x | Current HUD block |
| --- | --- | --- | --- | --- | --- |
| 1280×720 | 40 | ≈476 px (66 %) | lower | ≈400 px, plus speed lag (≈+150 px at 12 m/s) | top-left x51–411, y86–≈260: clear |
| 390×844 | 56 | ≈586 px (69 %) | ≈687 px (81 %) | ≈120–170 px | notice at y660–700: **covers rider** (A6) |
| 844×390 (landscape phone) | 21.7 | ≈258 px (66 %) | lower | ≈292 px | HUD x34–394, y86–≈256 with mastery and route hint: **touches rider** |

The landscape-phone overlap is a **new, computed risk** and needs a screenshot. It becomes part of GAME-029.

Conclusion: HUD positions are currently hand-placed per breakpoint and do not know where the rider or the route will be. The redesign needs:
- a **play-frame contract** shared by the camera (which composes the rider inside a known band) and the UI (which stays outside it);
- moving high-frequency HUD out of the Blazor circuit.

---

## 1. Game Design References

All entries are principles only: no UI, layouts, icons, fonts, copy or identity are reused (decision 2026-09-24).
- **Fact** means publicly documented by the developer/publisher or directly observable in official material.
- **Inference** means my interpretation, to be checked against a playthrough before it is quoted as fact.

### Reference 1
Game: Alto's Odyssey (Snowman / Team Alto, 2018) — [official site](https://www.altosodyssey.com/), [App Store page](https://apps.apple.com/us/app/altos-odyssey/id1182456409).

Feature studied: menus over the live world, Zen Mode and Photo Mode.

What works:
- *Fact (store and official copy):* it has a Zen Mode without score or failure pressure, and a Photo Mode for capturing moments of a run.
- *Fact (official trailers):* the main menu overlays the game world instead of a separate backdrop.
- *Inference:* menu chrome stays thin and sits to the side so the landscape remains the main image. Photo Mode being reachable from the run makes the player look at the scenery the art team built.

Relevant principle:
- The world is the backdrop of every menu.
- A low-pressure mode is a first-class choice, not a hidden toggle.
- Capture tools turn contemplation into an activity.

### Reference 2
Game: Journey (thatgamecompany, 2012) — [official page](https://thatgamecompany.com/journey/).

Feature studied: the title as part of play, and the minimal HUD.

What works:
- *Fact (observable in the official trailer and store material):* play happens with almost no on-screen HUD.
- *Inference, from commonly described openings (verify with a capture):* the game opens in the world and shows its title inside the scene at the first vista, not on a static menu. The first input is already movement.

Relevant principle:
- The title screen should be the first moment of the ride, not a gate before it.
- Information appears only when it matters and then gets out of the way.

### Reference 3
Game: Monument Valley (ustwo games, 2014) — [official site](https://www.monumentvalleygame.com/).

Feature studied: UI minimalism and chapter presentation.

What works:
- *Fact (official screenshots):* in-level UI is nearly absent, and titles and chapter names use restrained type on flat colour fields.
- *Inference:* each chapter opens with a title card that sets its mood, and one typographic voice across all screens creates the "premium" feel more than decoration does.

Relevant principle:
- One consistent typographic voice.
- Chapter cards as mood-setters.
- Colour fields taken from each world's palette rather than a fixed UI skin.

### Reference 4
Game: Hades (Supergiant Games, 2020) — [official site](https://www.supergiantgames.com/games/hades/).

Feature studied: UI feedback and end-of-run presentation.

What works:
- *Fact (official material):* rewards and choices appear as clear cards with a strong hierarchy of name, effect and flavour line.
- *Inference:* feedback is staged. Each new thing gets its own beat, and the end of a run is narrated as progress rather than failure, which invites "one more run".

Relevant principle:
- Results should reveal things in order: what you did, then what it earned, then what is new, then the next action.
- Every stage should be skippable.
- A run that ends is framed as progress.

### Reference 5
Game: Celeste (Maddy Makes Games / EXOK, 2018) — [official site](https://www.celestegame.com/).

Feature studied: Assist Mode and accessibility framing.

What works:
- *Fact (publicly documented in-game options):* Assist Mode lets players lower game speed and grant extra help such as invincibility or extra dashes.
- *Fact (widely reported in-game copy):* it is introduced with a non-judgemental message about its intent.

Relevant principle:
- Accessibility and assistance are granular, reversible settings, explained in plain words and never penalised or shamed.

---

## 2. Application to our game

### Problem
Horizons plays well, but it presents like a debug harness:
- one start card with a text field and three cards;
- a hand-placed HUD that covers the rider in portrait (ISS-023) and likely in landscape phones (§0);
- tiny text and glyph icons;
- destructive buttons within reach during play;
- a single audio popover;
- no title, intro, results staging, photo or accessibility options.

HUD values cross the Blazor Server circuit about 5×/s, and the touch jump button adds network round trips to input (A2, A3).

### Principles identified
1. The live world is the backdrop of every screen (Alto's Odyssey, Journey).
2. Show information only when it acts on a decision (Journey, Monument Valley).
3. One typographic voice with per-world colour fields (Monument Valley).
4. Results are staged, in order and skippable (Hades).
5. Low-pressure play and assistance are first-class and non-judgemental (Alto's Zen, Celeste Assist).
6. Capture tools turn contemplation into an activity (Alto's Photo Mode).

### What we should implement
1. **Title screen** on the live scene. The rider rides in attract mode (no score), the camera uses a *title* composition, and "Maintenez pour partir" drops straight into Voyage when appropriate.
2. **Intro** on first launch only (≤20 s, skippable) and a **credits** screen over a Zen ride.
3. Menus:
   - **mode select** (Voyage, Libre, Zen);
   - **chapter select**;
   - **biome select** for Libre and Zen;
   - **collection**;
   - **missions**;
   - **settings** with Audio, Graphics, Accessibility and Controls tabs.
4. A **JS-driven DOM HUD** (`runtime/Hud.js`) for everything that changes during a run:
   - distance and score;
   - combo pill, notices and route hints;
   - captions;
   - the touch jump button, JS-bound.

   Razor keeps menus, pause, results and settings.
5. A **play-frame contract**: the camera composes the rider and the next route inside a band, and the UI only uses the safe zones outside it. This fixes ISS-023 and the landscape-phone overlap.
6. **Staged results**, **photo mode**, and a **chapter title card** at each chapter start.
7. **Accessibility settings**:
   - reduced motion (defaults to the OS setting);
   - text size 100/125/150 %;
   - high-contrast HUD;
   - colour-blind-safe semantic accents;
   - an optional hyperlegible font;
   - remappable keys;
   - hold or toggle charge;
   - touch button position;
   - subtitles for narration;
   - assist options, if `mechanics.md` allows them.

### Why
The run already delivers a contemplative feel. Presentation is what makes it read as a premium, finished game. Moving the HUD off the circuit also removes a real latency and jitter source, and a mid-run freeze when the circuit reconnects.

### Expected player experience
- The page opens on a moving landscape with the rider already sliding.
- One hold starts the voyage, and menus feel like part of the world.
- During play, the only things visible are the rider, the route and a small, legible readout that never covers either.
- A run ends with a calm, staged recap, then the next horizon.
- Players who need larger text, less motion, other keys or subtitles find them in one place, described plainly.

### Technical impact
- New Razor components under `Components/Journey/`.
- CSS split into tokens, menus and HUD files.
- New `runtime/Hud.js`, which UiAgent owns once the H2-000 split exposes it.
- Additive exports in `Journey.razor.js`, coordinated by GameDirector (§6).
- Camera modes for CameraAgent.
- One settings store read in JS.
- `Update(...)` is retired after migration.
- Self-hosted OFL fonts.

### Performance impact
- Expected: **0 HUD interop calls per second during play**, against ≈4.8/s now, and fewer Razor diffs.
- The title and menus render the full scene, so their GPU cost equals gameplay. Mitigations:
  - no `backdrop-filter` over the canvas;
  - an optional 30 fps menu cap;
  - pixel-ratio respect through RenderQuality.
- Fonts add about 60–110 KB of woff2 (Latin subset, estimated, to be measured).
- The DOM HUD must stay under ~0.3 ms/frame (text writes only on change, transform/opacity animation only).
- All of this is benchmarked per §8 before being claimed.

---

## 3. Visual language — « Ligne d'horizon »

**Concept:** a travel notebook drawn on the sky. It uses one motif, **the horizon line**: a hairline with a small sun or moon dot.
- It appears as the progress bar, the selection indicator (the dot rises above the selected item), the panel top rule, the loading bar and the results timeline.
- Everything else is quiet type on the biome's own colour field.

**Original identity:**
- No silhouettes of mountains or characters in the UI.
- No bottom icon row à la mobile endless-runners.
- No robe or glyph calligraphy.
- The UI speaks through **type and line** only.

### 3.1 Typography

All typefaces are SIL Open Font License 1.1, self-hosted as woff2 Latin and Latin-1 subsets under `wwwroot/fonts/journey/`, with `OFL.txt` beside them.

| Role | Family | Use | Fallback stack |
| --- | --- | --- | --- |
| Display | **Fraunces** (variable: opsz, wght 300–600, SOFT) | Wordmark, screen titles, chapter cards, results headline | `Georgia, 'Times New Roman', serif` |
| UI / numerals | **Space Grotesk** (500/700), already used | Labels, buttons, HUD numbers with `font-variant-numeric: tabular-nums` (verify tnum support in the subset; otherwise fixed-width number boxes) | `system-ui, -apple-system, 'Segoe UI', sans-serif` |
| Legibility option | **Atkinson Hyperlegible** (400/700) | Replaces the UI family when « Police très lisible » is on. The display family stays for titles only at ≥32 px. | `Verdana, sans-serif` |

Loading and naming:
- Declare the families with Journey-specific names (`'Hz Display'`, `'Hz UI'`, `'Hz Legible'`) in `Journey.css`, so `App.razor` and the rest of the site stay untouched.
- Preload the display font only.
- Use `font-display: swap`.
- Archivo Black is retired **for Journey only**. At −0.06em tracking it reads as sporty energy, against the contemplative intent.

Type scale: rem-based, where `--hz-text-scale` multiplies the root size.

| Token | Size (100 %) | Notes |
| --- | --- | --- |
| `--hz-fs-caption` | 12 px | Minimum anywhere, including the HUD; replaces the 7–10 px labels |
| `--hz-fs-label` | 13 px, 700, tracking .08em, uppercase | Labels |
| `--hz-fs-body` | 16 px, line-height 1.5 | Body text |
| `--hz-fs-hud` | 20 px, 700, tabular | Distance and score |
| `--hz-fs-title` | clamp(32px, 5vw, 56px) | Display 400 |
| `--hz-fs-hero` | clamp(48px, 9vw, 112px) | Display 350, tracking −.02em; the wordmark uses real letter-spacing, not spaces (A10) |

Letter-spaced uppercase is limited to short labels (≤3 words). Sentences stay in sentence case for readability.

### 3.2 Colour tokens

Global (neutral) tokens:

| Token | Value | Note |
| --- | --- | --- |
| `--hz-paper` | `#fff8ea` | Primary text, kept |
| `--hz-ink` | `#0f1a2e` | Text on light surfaces; 16.5:1 against paper |
| `--hz-panel` | `rgb(15 26 46 / .78)` | Default panel, solid alpha, **no backdrop blur** |
| `--hz-panel-strong` | `rgb(15 26 46 / .94)` | High-contrast mode |
| `--hz-line` | `rgb(255 248 234 / .32)` | Hairlines |
| `--hz-focus` | `#ffffff` | 2 px ring plus a 4 px ink outer ring, visible on any sky |

Per-biome tokens:
- Derived at level selection from the level JSON, which already holds `skyTop`, `skyBottom`, `midColor`, `groundColor` and `accentColor`.
- JS writes them as CSS custom properties on `.journey`, in the same way the existing `--journey-accent` is set.
- This avoids one Razor render per biome switch.

| Biome (level) | `--hz-accent` | `--hz-field` (menu colour field, = skyTop) | `--hz-horizon` (= skyBottom) | Accent on panel | Ink on accent button | Paper on horizon |
| --- | --- | --- | --- | --- | --- | --- |
| Dunes (aube-des-dunes) | `#ffe1a0` | `#263f69` | `#f6b68a` | 11.2:1 | 9.6:1 | **1.66:1**, never place bare text here |
| Canyon (falaises-roses) | `#ffd4ba` | `#384579` | `#f3a2a1` | 10.4:1 | ≈9:1 | **1.89:1** |
| Oasis (jardins-du-ciel) | `#bfe8d8` | `#142b52` | `#889aba` | 10.7:1 | 9.2:1 | 2.69:1 |
| Ruins (arches-de-lune) | `#ffc47e` | `#0b0a24` | `#6d63a2` | 9.1:1 | ≈9:1 | 5.0:1 |

Contrast rule (from A7): any text over the live scene sits on a `--hz-panel` plate, or on a local ink gradient scrim ≥60 % alpha behind the text. Text-shadow alone is not enough.

Semantic tokens: meaning is **never** carried by the biome accent, and the accent is decorative only.

| Token | Default | Colour-blind-safe mode (Okabe–Ito-derived) | Always paired with |
| --- | --- | --- | --- |
| `--hz-ok` (goal met) | accent | `#56B4E9` (6.2:1 on panel) | ✓ icon and the word « réussi » |
| `--hz-risk` (combo about to bank) | `#ffb08a` | `#E69F00` (6.3:1) | Bar shape change: dashed and thinner |
| `--hz-new` (unlock, record) | `#fff3b0` | `#F0E442` (10.8:1) | « Nouveau » label |
| `--hz-locked` | paper at 55 % | same | Lock icon and hint text |

### 3.3 Motion rules

Duration tokens:

| Token | Duration | Use |
| --- | --- | --- |
| `--hz-d1` | 120 ms | Press feedback |
| `--hz-d2` | 240 ms | Panel or pill |
| `--hz-d3` | 480 ms | Screen change |
| `--hz-d4` | 1200 ms | Camera blend |

Easing:
- Enter: `cubic-bezier(.22,1,.36,1)`.
- Exit: `cubic-bezier(.64,0,.78,0)` at about 0.6× the entry duration.
- No bounce or overshoot on text.

Rules:
1. Animate only `opacity` and `transform`, which the compositor handles. Never animate width or top, including the progress and grace bars, which use `transform: scaleX`.
2. Screens enter with a 12 px rise plus a fade. Staggers are 60 ms, for at most 5 items.
3. HUD numbers never "roll" during play. They just update. Count-ups exist only in results.
4. The world moves and the UI is still: no looping idle animations in menus except the sun dot's slow drift (≥8 s period).
5. Reduced motion is **« Système » by default** (`prefers-reduced-motion`), and can be set to Oui or Non. When on:
   - camera blends become 200 ms crossfade cuts;
   - no rise offsets and no stagger;
   - no pulse or scale on combo steps;
   - opacity fades are ≤150 ms;
   - VFX is asked to reduce speed streaks and flashes (a VfxAgent hook, §6).
6. No flashing above 3 Hz. Bloom pulses on rewards are capped when « Limiter les flashs » is on.

### 3.4 Iconography

This replaces the font glyphs (A9).
- Original inline SVG set on a 24 px grid: 1.5 px stroke, round caps and joins, `currentColor`, no fills except the dot.
- Delivered as one `<svg><symbol>` sprite, `wwwroot/img/journey/icons.svg`, referenced with `<use>`.
- Every icon has a text label, or `aria-hidden` next to visible text.

Initial set (18 icons):

| Group | Icons |
| --- | --- |
| Horizon motif | sun-dot, moon-dot |
| Scoring | shard (éclat: an elongated rhombus), score (small rising arc), combo (two linked arcs) |
| Route | route-fork (Y with an upper branch), skyway (deck line over a pier) |
| Audio | wind, sound-on, sound-off |
| Navigation | settings (three slider lines, *not* a gear, which avoids the emoji), pause, play, back, close |
| Other | photo (frame corners), lock, check, person (voyageurs) |

The shard icon also becomes the collection-item badge.

### 3.5 Layout grids

| Class | Condition | Grid | Margins | Menu placement |
| --- | --- | --- | --- | --- |
| Desktop | width ≥ 1024 and height ≥ 600 | 12 columns, 24 px gutter | clamp(24px, 4vw, 72px) + safe-area | Left column (cols 1–5). The camera composes the rider in cols 7–11 (§5.2). |
| Landscape compact | height < 600 **or** 700 ≤ width < 1024 | 8 columns, 16 px gutter | max(16px, safe-area) | Left rail (cols 1–3) plus a scrolling content area (cols 1–4). The scene stays visible on the right half. |
| Portrait | width < 700 and aspect < 0.85 | 4 columns, 16 px gutter | 16 px + safe-area | **Bottom sheet**, max 62 % of the height, scrolls inside. The scene is visible above it, with the rider composed at 30–40 % from the top in menu camera modes. |

Touch targets are ≥44×44 CSS px everywhere, including the header controls, which are 35 px today (A8). Focus rings are never clipped by `overflow: hidden` parents.

### 3.6 HUD safe zones — the play-frame contract

Definitions (in CSS px, computed from the camera, §6.3):
- **Rider box:** rider screen position ±1.5 u horizontally and −1 u/+2.5 u vertically. That is ±60 px/+100 px on desktop and ±84 px/+140 px in portrait.
- **Route corridor:** from the rider's x to the right edge. Vertically it spans the rider's y −1.5 u up to the skyway deck height +1.5 u (the value is provisional until CameraAgent measures deck height and jump apex per biome).
- **Protected area** = rider box ∪ route corridor. **No HUD element may overlap it**, at any time, in any mode.

The camera guarantees placement: CameraAgent keeps the rider inside a **rider band** per class. The UI then places its zones outside that band.

| Class | Rider band (camera target) | HUD zone A (status) | HUD zone B (events: combo, notice, route hint, captions) | HUD zone C (controls) |
| --- | --- | --- | --- | --- |
| Desktop | x 25–45 %, y 55–75 % | Top-left, y ≤ 22 % | Top-centre-right column, y 12–30 %, right of zone A | Bottom-left: pause button 44 px. No end-run button in the HUD. |
| Landscape compact | x 30–45 %, y 58–78 % | **Single line** top-left, y ≤ 14 % | Top-right, y ≤ 26 % | Bottom corners only if a jump button is enabled |
| Portrait | x 20–45 %, y 55–78 % | Single line at the top, under the header, y ≤ 12 % | **Stacked under zone A, y 12–26 %** (fixes ISS-023) | Bottom strip y ≥ 88 %. Optional jump button bottom-*left* by default, because the downhill route runs toward the lower right. |

Rules:
1. Zones never move to chase the rider, since UI motion competes with the world. The camera keeps the rider out of the zones instead.
2. When text scale is 150 %, zone B wraps to at most 2 lines, then truncates the hint wording. Priority order is caption > reward notice > route hint > milestone.
3. Captions share zone B. If narration plays during a reward, the reward notice waits (up to 1.5 s) instead of stacking.
4. Automated check: at 390×844, 844×390, 768×1024, 1280×720 and 1920×1080, the HUD element rects must never intersect the protected area computed from `snapshot().riderScreen` (§8).

---

## 4. Screen-by-screen spec

UI copy is French, in line with the current game. `[ ]` = button, `( )` = toggle or choice, `|===|` = slider, `—•—` = horizon line with its dot, `~~~` = live 3D scene, `R` = rider.

### 4.1 Loading and boot
Owner: static markup in `Journey.razor`, **updated directly by JS**.

This markup renders during server prerender, before the circuit connects (A1), so something is visible at once.

```
~~~~~~~~~~~~ gradient from level/sky tokens (no canvas yet) ~~~~~~~~~~~~
                          H O R I Z O N S           (Fraunces, letter-spacing)
                     ———————————•——————————         stage-based progress line
                        Préparation du paysage…     aria-live=polite, aria-busy
```

- The stages are real, not fake percentages, and each moves the dot one step:
  1. `module` (Journey.razor.js import);
  2. `renderer` (WebGPU/WebGL init);
  3. `assets` (5 GLBs, done/total);
  4. `level` (JSON);
  5. `world` (environment and textures; ISS-015 heavy case);
  6. `warmup` (the first rendered frame).
- JS writes `data-stage` and text into `#journey-loading`, with no .NET calls.
- The level manifest is fetched **in parallel** with assets, so level names can already appear on the title screen (A5).
- **Error** state: same layout, with a message panel plus [Réessayer] and [Retour à l'accueil]. It keeps the existing `_loadError` and `RetryLoad` semantics, and focus moves to [Réessayer].
- WebGPU/WebGL unavailable: explicit copy (« Votre navigateur ne peut pas afficher ce paysage 3D ») with no retry loop.

### 4.2 Intro
First launch only (flag in settings) and replayable from Credits.

```
t=0     black-blue field → sky fades in (camera: intro path, high over the horizon)
t=2s    "Au bord du monde, le sable garde la mémoire des voyageurs."   ← caption (zone B)
t=6s    camera descends toward R riding (attract), title letters settle on the horizon line
t=10s   "Maintenez pour partir"  (pulse-free; soft fade in)
        [Passer ›]  bottom-right, also: hold any jump input 0.6 s
```

- Total ≤ 20 s. The narration lines come from `progression-story.md`, not this doc.
- Every narration line has a subtitle and is also available as text if audio is muted.
- Skipping is **hold-to-skip** (0.6 s) for touch and keys, so a stray tap never skips. Escape or [Passer] skips instantly.
- Reduced motion: no camera path. It becomes three crossfaded still frames with captions.

### 4.3 Title
This is the live scene, with the rider in attract mode.

Desktop:
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ← Jeremy Lab                                              (son)  [≡ réglages]│
│                                                                              │
│  H O R I Z O N S                         ~~~~~~~~ sky / ridges ~~~~~~~~~~    │
│  ——————•————————                                                             │
│  Chapitre III · Les falaises roses     ~~~~~~~~~~~~~   R  ~~~~~~ route ~~~   │
│                                                                              │
│  [ Continuer le voyage  → ]   (primary, default focus)                       │
│  [ Choisir un mode ]                                                         │
│  [ Collection ]   [ Missions ]                                               │
│                                                                              │
│  Maintenez  Espace  pour partir                    ● 3 voyageurs en route    │
└──────────────────────────────────────────────────────────────────────────────┘
```

Portrait:
```
┌──────────────────────┐
│ ←            (♪)  ≡  │
│  ~~~~ sky ~~~~~~~~~  │
│   ~~~~~  R  ~~~~~~   │  ← camera title mode places R at ~35 % height
│  ~~~~~~~~~~~~~~~~~~  │
├──────────────────────┤  bottom sheet (≤ 62 %)
│ H O R I Z O N S      │
│ ———•——————           │
│ [ Continuer  → ]     │
│ [ Choisir un mode ]  │
│ [Collection][Missions]│
│ Maintenez pour partir│
└──────────────────────┘
```

- **Hold anywhere on the scene** (or hold Space, which is not a button focus) runs a 0.6 s fill on the horizon line. It then continues into **Voyage**, or into the last mode played. It is the same gesture as the first jump, so the title *is* the first input (Journey principle).
- If a different level must load, it goes through Loading (level stage only), with no full reload.
- **First launch** (no save): the primary label is « Commencer le voyage ». « Continuer » is hidden.
- **Player name:** it moves out of the start card into Settings › Profil. It only matters for multiplayer presence, and it defaults to « Voyageur ».
- The online count is shown small, bottom-right, with the person icon.

### 4.4 Mode select
```
┌─────────────────────────────── Choisir un mode ──────────────────── [× Retour]┐
│                                                                               │
│  ┌──────────────────┐   ┌──────────────────┐   ┌──────────────────┐           │
│  │ VOYAGE           │   │ LIBRE            │   │ ZEN              │           │
│  │ Un récit en      │   │ Course sans fin, │   │ Sans score, sans │           │
│  │ chapitres.       │   │ score et défis.  │   │ chute. Juste le  │           │
│  │ Chap. 3/8 —•—    │   │ Record 2 410 m   │   │ vent.            │           │
│  └──────────────────┘   └──────────────────┘   └──────────────────┘           │
│      selected: sun-dot rises above the card + aria-pressed + "Sélectionné"    │
└───────────────────────────────────────────────────────────────────────────────┘
```

- Arrow keys use a roving tabindex. Enter continues. Escape goes back.
- Portrait: the three cards stack as full-width rows in the sheet.
- Hovering or focusing a card crossfades the camera mood (for example, Zen mode uses the calm music mix).

### 4.5 Chapter select (Voyage)
```
┌ Voyage ───────────────────────────────────────────────────────── [× Retour] ┐
│  ——•———•———•———○———○———○———○———○   ← timeline, one dot per chapter         │
│   I   II  III  IV  V   VI  VII VIII                                         │
│                                                                              │
│  Chapitre III                                                                │
│  Les falaises roses                    (Fraunces, title)                     │
│  « Les vents dessinent des chemins entre les roches. »                       │
│  Éclats trouvés 12/30 · Défis 2/3 · Souvenir ◇ non trouvé                    │
│                                                                              │
│  [ Reprendre le chapitre → ]   [ Rejouer depuis le début ]                   │
│  Chapitre IV — verrouillé : terminez le chapitre III.   (lock icon + text)   │
└──────────────────────────────────────────────────────────────────────────────┘
```

- The scene behind previews the chapter's biome. The preview switch uses the existing `selectLevel` gate and disables choices while it is in flight (decision 2026-09-24).
- Chapter count, names, locks and collectibles come from `progression-story.md`. The UI renders any N between 1 and 12.
- The **chapter title card** at chapter start is a 2.5 s overlay in zone B, with display type and the horizon line, and is skippable. It uses no HUD during that time.

### 4.6 Libre and Zen biome select
Libre and Zen use the same component with a mode flag.

```
┌ Libre ────────────────────────────────────────────────────────── [× Retour] ┐
│  ( Dunes ) ( Canyon ) ( Oasis ) ( Arches )   ← segmented, arrow keys         │
│                                                                              │
│  L'aube des dunes · Désert doré · difficulté ●○○○                            │
│  Record 2 410 m · Meilleur score 18 300 · Défis 3/3 ✓                        │
│  [ Partir → ]                                                                │
└──────────────────────────────────────────────────────────────────────────────┘
```

- The Zen variant hides record and score and shows « Durée la plus longue » only if `progression-story.md` keeps it.
- Difficulty is shown by dots plus text (« difficulté 1 sur 4 »), never by colour alone.

### 4.7 Collection
```
┌ Collection ──────────────────── ( Planches ) ( Écharpes ) ( Souvenirs ) ( Photos ) ┐
│  ┌────┐ ┌────┐ ┌────┐ ┌────┐ ┌────┐        Écharpe « Aube »                        │
│  │ ◇✓ │ │ ◇  │ │ [L]│ │ [L]│ │ [L]│        Trouvée au chapitre II.                  │
│  └────┘ └────┘ └────┘ └────┘ └────┘        [ Équiper ]   ← live rider updates      │
│  grid: 5 cols desktop / 4 compact / 3 portrait, roving focus                       │
│  Locked item: silhouette-free lock tile + hint « Terminez 3 défis dans le canyon » │
└────────────────────────────────────────────────────────────────────────────────────┘
```

(`[L]` = the SVG lock icon.)

- Categories and items come from `progression-story.md`. Rider cosmetics need a `setCosmetic(slot, id)` hook (AnimationAgent/AssetAgent).
- The camera switches to **showcase** mode (§6.3): close on the rider, with the ride slowed to a crawl.
- The Photos tab shows local captures (IndexedDB, capped at 24; §4.11). It is hidden until the first capture.

### 4.8 Missions
```
┌ Missions ────────────────────────────────────────────────────── [× Retour] ┐
│  Active                                                                     │
│  ✦ Traverser l'aqueduc sans toucher le sol     ▓▓▓▓▓░░░  3/5   Récompense ◇│
│  ✦ Enchaîner un combo ×4                        ░░░░░░░░  0/1               │
│  ✦ Parcourir 3 000 m en mode Zen                ▓▓▓░░░░░  1 120/3 000       │
│  Réussies (12)  ▸                                                           │
└─────────────────────────────────────────────────────────────────────────────┘
```

- Progress bars carry both the number and the text, and ✓ marks completion.
- A mission completed during a run is announced once in zone B (« Mission réussie ») and again on the results screen.
- **Existing mastery goals** (the three per run) appear here as "Défis de course", so they are not duplicated.

### 4.9 Settings
A modal panel, reachable from the title, the pause menu and the header. The tabs use `role=tablist`.

```
┌ Réglages ── ( Audio ) ( Graphismes ) ( Accessibilité ) ( Commandes ) ( Profil ) ─ [×]┐
│ AUDIO                                                                                 │
│  Général   |=========•==|  80      Musique |======•=====| 60                          │
│  Effets    |=========•==|  80      Vent    |===•========| 35                          │
│  ( Son activé )   ( Sons d'interface )                                                │
│ GRAPHISMES                                                                            │
│  Qualité  ( Auto ) ( Élevée ) ( Équilibrée ) ( Économie )                             │
│  Halo lumineux ( oui )  Particules ( normales / réduites )  Menus à 30 i/s ( auto )   │
│ ACCESSIBILITÉ                                                                         │
│  Réduire les animations ( Système / Oui / Non )                                       │
│  Taille du texte ( 100 % / 125 % / 150 % )      Police très lisible ( non )           │
│  HUD à fort contraste ( non )   Accents adaptés au daltonisme ( non )                 │
│  Opacité du HUD |=====•====|    Limiter les flashs ( non )                            │
│  Sous-titres ( oui )  taille ( M ) fond ( oui )                                       │
│  Aide au voyage ▸ (Celeste-style, only options mechanics.md approves:                 │
│      vitesse du jeu 70/85/100 %, réception plus tolérante…)                           │
│ COMMANDES                                                                             │
│  Sauter / charger  [ Espace ] [ ↑ ]  [ Modifier ]                                     │
│  Pause             [ Échap ]         Photo [ P ]                                      │
│  Charge du saut ( Maintenir / Appui pour basculer )                                   │
│  Bouton tactile ( gauche / droite / masqué — toucher l'écran suffit )  taille ( M/L ) │
│ PROFIL   Nom du voyageur [ Voyageur______ ]    [ Revoir l'intro ] [ Crédits ]         │
│                                                            [ Réinitialiser l'onglet ] │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- **Portrait:** full-height sheet. Tabs become a horizontally scrollable chip row, and each section is a list.
- **Persistence:** one JSON key, `journey-settings-v1`, read and written **in JS**. The four existing keys `journey-volume-*` are migrated once, which removes the 8 round trips (A4). Razor receives the settings object in the `initialize` result.
- **Effects** apply live: CSS variables for text, contrast and colour; runtime calls for audio, quality and input.
- **Remapping:** « Modifier » listens for the next key.
  - Escape cancels the listen.
  - Conflicts are shown inline (« Déjà utilisée pour Pause — échanger ? »).
  - Tab, Enter and Escape cannot be bound to jump, which keeps navigation safe.
  - Gamepad support is out of scope (no Gamepad API today) and listed as future work.
- **Hold vs toggle:** semantics owned by GameplayAgent. In toggle mode the first press starts the charge and the second press launches. In the air, the first press starts rotation and the second stops it. Cancel rules (blur, pointer cancel) must still never launch (decision 2026-09-24).

### 4.10 Pause
A Razor dialog. JS dims the scene instantly when the pause starts, so it is visible before the round trip completes.

```
┌──────────────────────────── (scene frozen, ink scrim 55 %) ─────────────────────────┐
│                     Un moment de calme                                               │
│                     Pause                        (Fraunces)                          │
│                     1 240 m · 8 450 points · défis 2/3                               │
│                     [ Reprendre → ]   (focus)                                        │
│                     [ Mode photo ]  [ Réglages ]                                     │
│                     [ Recommencer ]  [ Terminer la course ]  ← confirm step          │
│                     [ Menu principal ]                                               │
│                     Échap ou toucher « Reprendre »                                   │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- Focus moves to [Reprendre], Tab is trapped, Escape resumes, and focus returns to the pause button on close (A11).
- **Terminer, the back link, and the sound and settings buttons move here** out of the run HUD (A12). The run HUD keeps only a 44 px pause button in zone C.
- Values come from a single `getRunSummary()` call when the dialog opens, not from streaming.
- Opening Settings from pause stacks the panel. Escape closes Settings first and does not resume the run.

### 4.11 Photo mode
Entered from pause or results, or with the P key during a run. It always pauses the simulation.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│   ┼             ┼             ┼          (optional rule-of-thirds guides)     │
│                     ~~~~~~~~~~~   R   ~~~~~~~~~~~~                            │
│   ┼             ┼             ┼                                               │
│ ┌─────────────────────────────────────────────────────────────────────────┐   │
│ │ Cadrer: glisser · Zoom: molette/pincer · ← → ↑ ↓ · + −                  │   │
│ │ Ambiance ( Naturelle ) ( Aube ) ( Encre ) ( Nuit claire )               │   │
│ │ Vignette |===•====|  Voyageur ( visible )  Repères ( non )              │   │
│ │ [ Masquer l'interface H ]   [ Capturer ⏎ ]   [ Quitter Échap ]          │   │
│ └─────────────────────────────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────────┘
```

- Portrait: the controls collapse into a bottom bar with 3 icon+label buttons plus a « Plus » sheet.
- **Camera:** pan is clamped to the streamed chunk range, so it never shows unbuilt world. The bounds are about ±8 u in x and ±4 u in y around the rider. Zoom is 0.7–1.6× (orthographic zoom). The horizon is not rolled.
- **Ambiances** are original grades built only from uniforms that already exist or are cheap: output saturation (currently the constant 1.08, which would become a uniform), exposure (`toneMappingExposure`) and the existing fog density. There are no new passes. A time-of-day scrub is optional and only if `living-world.md` exposes it (EnvironmentAgent).
- **Capture** happens entirely in JS: render one frame and read the canvas (see Risk R4 for WebGPU). The optional small wordmark is burned into a 2D canvas, the result is downloaded as `horizons-{biome}-{yyyymmdd-hhmm}.png`, and a JPEG thumbnail (≤300 KB) is stored in IndexedDB for Collection › Photos. **Image bytes never cross the Blazor circuit.**
- HUD, remote riders' labels and every other UI are hidden in the capture.

### 4.12 Results
A staged Razor screen. The data comes from `getRunSummary()` / `OnRunFinished(summary)`.

```
Stage 0  (0–0.6 s)  HUD fades; camera → results mode (slow pull-back + lift toward sky),
                    rider coasts; music sting (existing 'comboBank' / results cue)
Stage 1  (0.6–1.4)  ——————————————•  1 240 m      horizon line draws, distance counts up
Stage 2  (1.4–2.6)  Points de glisse     4 100
                    Figures              2 300
                    Combos encaissés     1 650   (×4 max)
                    Défis de course      +650
                    ─────────────────────────
                    Total                8 700    (tabular, right-aligned)
Stage 3  (2.6–3.4)  ✓ Réception d'une figure  ✓ Figure sur la voie haute  ○ Deux éclats hauts
Stage 4  (3.4–4.0)  Nouveau record · +180 m      (only if beaten; --hz-new + label)
Stage 5  (4.0–…)    Missions : « Enchaîner un combo ×4 » réussie · Débloqué : Écharpe « Aube »
Stage 6  actions    [ Repartir → ] (focus)  [ Mode photo ]  [ Changer de voyage ]  [ Menu ]
```

Portrait layout: a bottom sheet with the same stack and the actions pinned at the bottom.

- Any press (tap, Enter, Space or the jump key) **jumps to stage 6**. A second press is then needed to act, which prevents accidental « Repartir ».
- Reduced motion: stage 6 appears immediately with all values.
- Screen readers get one `role=status` summary after staging: « Course terminée : 1 240 mètres, 8 700 points, 2 défis sur 3, nouveau record. »
- The **score breakdown** requires GameplayAgent to accumulate categories (it only has a total today). If that is not available, stage 2 shows total and combo only.
- Zen mode: stages 1, 5 and 6 only, with calmer copy (« Le vent vous a porté 3 120 m. »).
- Copy frames the end as progress (Hades principle): « Encore un horizon », never « Game over ».

### 4.13 Credits
The credits scroll slowly over a Zen attract ride, with the camera in title mode.

Content:
- Jeremy Lab;
- design and code credits;
- audio attributions (read from the existing `wwwroot/audio/journey/ATTRIBUTION.md`);
- fonts (OFL, with the names of the three families);
- three.js (MIT).

Hold to speed up, Escape to go back. The screen is available from Settings › Profil and after the final chapter.

### 4.14 In-run HUD
Built by `Hud.js`, as DOM outside Razor.

Desktop:
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [A] 1 240 m  ——•—— (to next 500 m)        [B]   ×3  1 200 en jeu  ▔▔▔▔▔▁▁    │
│     ◇ 12   ↗ 8 450                                  PASSAGE HAUT · 1/2       │
│     défis ●●○                                                                │
│                                                                              │
│                     ~~~~~~~~~~~  R  ~~~~~~~~~ route corridor ~~~~~~~~~~      │
│                                                                              │
│ [C] ‖ pause                                                                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

Portrait:
```
┌──────────────────────┐
│ ‖  1 240 m ◇12 ↗8450 │  zone A single line (pause button included, 44 px)
│ ×3 · 1 200 en jeu ▔▔ │  zone B stack: combo
│ PASSAGE HAUT · 1/2   │                 route hint / notice / caption
│   ~~~~ sky ~~~~      │
│   ~~~~  R  ~~~~~~~   │  rider band 55–78 %
│ ~~~~~~~~~~~~~~~~~~~~ │
│ (↑)                  │  zone C: optional jump button, left, ≥ 88 %
└──────────────────────┘
```

Changes from the current HUD:
- Speed moves to the Graphics › "Afficher la vitesse" option.
- The online count moves to pause and title.
- The permanent control hint shows only until the first successful jump plus one act.
- Mastery becomes 3 dots (●/○ plus an aria text summary).
- The progress bar gets a visible "prochain jalon" label on first appearance.

Accessibility of the HUD:
- Numeric readouts are `aria-hidden`; the pause dialog carries the summary.
- One **persistent** polite live region (always in the DOM) receives notices, route hints and captions, throttled to ≥1.5 s apart.
- The combo is announced only on open and bank, not on every change (A11).

High-contrast HUD:
- All zones sit on `--hz-panel-strong` plates with a 1 px paper border.
- HUD opacity is locked to 100 %.
- The combo grace bar is 4 px, and dashed when closing.

---

## 5. Architecture

### 5.1 What stays Razor and what becomes the JS DOM HUD

| Layer | Owner | Why |
| --- | --- | --- |
| Screen state, menus (title, mode, chapters, biomes, collection, missions, settings, pause card, results, credits) | **Razor** (`Components/Journey/*.razor`) | Low frequency, rich markup, forms, focus management; keeps .NET as the menu source of truth |
| Loading overlay text and progress | Static Razor markup, **mutated by JS** (`#journey-loading`) | Must show during prerender and circuit connect (A1) |
| In-run HUD (zones A/B/C), notices, combo, route hints, captions, chapter title card, touch jump button, instant pause dim | **JS DOM** (`wwwroot/js/journey/runtime/Hud.js`) | Up to 5 updates/s plus per-frame grace bar; input latency (A2, A3); survives circuit reconnects |
| Photo mode controls | **JS DOM** (`runtime/PhotoMode.js`, new) | Pointer drag and pinch at frame rate; capture bytes stay local |
| Per-biome CSS tokens | JS sets custom properties on `.journey` at `selectLevel` | No Razor render per biome |
| Settings store | JS (`runtime/Settings.js`, new) + Razor UI | One read at initialize; Razor renders controls and JS persists and applies |

Rules:
- Razor renders `<div id="journey-hud-root" @ref="_hudRoot"></div>` **unconditionally and with no child content**, so Blazor never diffs or removes nodes that JS owns. The same applies to `#journey-photo-root` and `#journey-loading` (whose children are static).
- Blazor reconnect: if the circuit drops mid-run, the JS HUD and Escape pause keep working. `Hud.js` shows a small « Connexion perdue — le voyage continue » pill. Menus wait for the default reconnect UI, which is restyled with tokens later (optional).
- Alternative considered and rejected for now: switching `/journey` to `InteractiveWebAssembly`. The page already lives in the Client project, but `Routes` sets a global InteractiveServer mode, so a per-page switch means changing `App.razor` for the whole site plus a WASM download. That is a GameDirector-level decision and is listed in Risks.

### 5.2 Interop API

This is the `Journey.razor.js` facade. Every change goes through GameDirector: all additions are **additive**, and the existing exports stay until P6 cleanup.

Existing exports and what happens to them:

| Export | Future |
| --- | --- |
| `initialize(stage, dotnet) → levels[]` | Extended (below) |
| `selectLevel(id)` | Kept; also sets biome CSS tokens |
| `start(name) → bool` | Kept as a shim over `startRun` |
| `endRun()` | Kept (called from the pause confirm) |
| `togglePause() → bool` | Kept |
| `setSound(bool)`, `setVolume(channel, value)` | Kept, called by `applySettings` |
| `setArtSetting(name, value)` | Debug only |
| `press()`, `release()`, `cancelInput()` | Touch button moves to JS, then deprecated from Razor |
| `uiClick()` | Kept (menu SFX) |
| `dispose()` | Extended to dispose Hud, Photo and Settings |

JS → .NET callbacks today: `SetPaused(bool)` (kept) and `Update(16 ints/strings)` (**retired in P6**; during P1–P5 it is throttled to 1 Hz and used only as a fallback).

Proposed additions:

```js
// Lifecycle
initialize(stage, dotnet, { hudRoot, loadingRoot, photoRoot }) → { levels, settings, save }
//   settings = parsed journey-settings-v1 (migrated), save = progression summary if ProgressionAgent exposes one

// Presentation / screens (low frequency, idempotent)
setPresentation(mode, options)      // mode: 'boot'|'intro'|'title'|'menu'|'showcase'|'preview'|'play'|'photo'|'results'|'credits'
                                    // drives: camera mode (§6.3), attract sim on/off, HUD visibility, audio mix, menu fps cap
                                    // options: { insets:{top,right,bottom,left} px of UI covering the scene, previewLevelId }
playIntro() → Promise<'completed'|'skipped'>   ;  skipIntro()

// Runs
startRun({ mode:'voyage'|'libre'|'zen', levelId, chapterId?, name }) → bool   // replaces start(name)
getRunSummary() → { distance, score, coins, best, mastery, highPickups, maxCombo,
                    breakdown?:{ ride, tricks, combos, mastery }, newRecord, missions?:[], unlocks?:[] }

// Settings
applySettings(partial) → settings   // merges, persists, applies (audio, quality, input map, hold mode,
                                    //  reduced motion → camera/VFX, touch button, subtitles)
                                    //  CSS-only keys (textScale, contrast, colour mode) are applied by Settings.js to .journey dataset

// Photo
enterPhoto() → bool ; exitPhoto() ; setPhotoOption(name, value) ; capturePhoto() → Promise<{ fileName }>

// Cosmetics (if progression adds them)
setCosmetic(slot, id)
```

JS → .NET callbacks (low frequency only):
- `OnRunPhase(phase)`, where phase is `'playing'|'paused'|'finished'|'photo'`. This replaces the `finished` flag in `Update`.
- `OnRunFinished(summary)`: sent once.
- `OnLoadStage(stage, error?)`: only for error and completion, because the progress text is written straight to the DOM.
- `OnIntroEnded(result)`.

`Hud.js` contract. The module is created by the H2-000 split. UiAgent owns its rendering after the split, and GameplayAgent owns *what* data is emitted.

```js
createHud(root, settings) → {
  frame(model),      // called every RAF by runtime; writes DOM only when a field changes;
                     // text fields coalesced to ≤10 Hz, grace bar via transform each frame
  notice(text, priority), caption(text, ms), chapterCard(title, subtitle),
  setMode(mode),     // 'hidden'|'play'|'zen'|'photo'
  applySettings(settings), setConnection(ok), dispose()
}
model = { distance, coins, score, milestoneProgress, mastery, highPickups,
          combo:{ multiplier, pending, grace01 } | null, routeHint, online }
```

Note: if the split's `Hud.js` currently wraps `updateHud` → `dotnet.invokeMethodAsync('Update')`, P1 swaps only its **sink** from interop to DOM. The data assembly logic does not change, so gameplay behaviour does not change.

### 5.3 Camera hooks for CameraAgent

CameraAgent owns the runtime camera module. These are requests, not implementations.

| Mode | Composition | Motion | Reduced motion |
| --- | --- | --- | --- |
| `follow` (existing) | Existing lead and lag compensation, **plus** respect for the rider band per layout class (§3.6). Portrait lead rises from ≈1.7 u to about 2.4–2.8 u so the fork ramp is visible (ISS-023 second half). Target y is biased so the rider stays in the 55–78 % band when y clamps. | Existing damping | Same |
| `title` | Rider at the centre of the scene area *not* covered by `insets`: desktop x ≈62 %, y ≈60 %; portrait y ≈35 % above the sheet. Extra 1–2 u of sky. | ±0.15 u slow sway (≥10 s period); rider in attract ride | Static offset |
| `menu` / `preview` | Like title; `previewLevelId` shows the start vista of that biome (existing preview pose, improved with insets) | Blend 1.2 s | Cut |
| `showcase` | Close on the rider (orthographic zoom ≈1.5), rider slowed to a crawl | Blend | Cut |
| `intro` | Keyframed path: list of `{dx, dy, zoom, ms, ease}` relative to the rider, ending exactly on the `title` pose | Scripted | 3 stills |
| `results` | Decouples from follow: pull back (zoom 0.85) and lift 2 u toward the sky over 1.5 s while the rider coasts to a stop (GameplayAgent coast) | Once | Cut |
| `photo` | Free pan and zoom clamped to streamed chunks and ±8/±4 u; the simulation is paused | Direct | Direct |

Also needed:
- `setFrameInsets(px)`, so every mode composes inside the uncovered area.
- `snapshot().riderScreen = { x, y, boxPx }` in debug diagnostics, for the automated overlap benchmark (§8).
- Blends interpolate position and zoom only, and never change view height, which would change streamed chunk counts and draw calls (PerformanceAgent).

Title and attract simulation: GameplayAgent adds an `attract` flag.
- The rider rides passively (which already works without input).
- No score, combo, pickups-to-save, SignalR `join`/`broadcast`, SFX, or best-distance write.
- Music uses the "menu" mix (AudioAgent/MusicAgent: −6 dB plus a gentle low-pass, no phrase restart; this reuses the `pause`/`resume` semantics).
- Starting from the title either continues the same world with a reset (`resetPlayer` + `snapCameraToSpawn` plus a blend) or reloads through `selectLevel` when the level differs.

### 5.4 Screen state machine

Razor owns it as a `JourneyScreen` enum. JS owns `runPhase`.

```
            ┌────────┐ load ok  ┌────────┐ first launch ┌───────┐ end/skip
  BOOT ───▶ │LOADING │────────▶ │ (gate) │─────────────▶│ INTRO │──────────┐
            └───┬────┘          └───┬────┘              └───────┘          ▼
          error │                   └──────────────────────────────────▶ TITLE ◀──────────────┐
                ▼                                                    │  │  │  │              │
             ERROR ──retry──▶ LOADING                     hold/continue │  │  └─▶ CREDITS ───┤
                                                                     ▼  │  └────▶ COLLECTION ┤
                     MODE_SELECT ◀──────────── "Choisir un mode" ───────┘  └──────▶ MISSIONS ┤
                      │     │     │                                                          │
               Voyage │ Libre│  Zen│                                                          │
                      ▼     ▼     ▼                                                          │
                 CHAPTERS  BIOMES(libre|zen)                                                 │
                      └──┬──┘                                                                │
                  go     ▼                                                                   │
                     PREPARING (selectLevel in flight; choices disabled) ──error──▶ inline error, retry
                         │ ok + startRun() == true
                         ▼
             ┌────▶ PLAYING ──Esc/‖/tab hidden──▶ PAUSED ──Réglages──▶ SETTINGS(overlay) ─▶ back
             │         │  ▲                         │  │  └─Photo──▶ PHOTO ──Esc──▶ PAUSED
             │         │  └──────Reprendre──────────┘  └─Terminer(confirm)─┐
             │         │ finish/endRun                                      ▼
             │         └──────────────────────────────────────────────▶ RESULTS ──Photo──▶ PHOTO ─▶ RESULTS
             └──────────────── Repartir ─────────────────────────────────┘   └─Changer/Menu──▶ MODE_SELECT/TITLE
  SETTINGS is an overlay reachable from TITLE, MODE_SELECT, PAUSED (returns to caller; Esc closes it first).
```

Transition table (key rows):

| From → To | Trigger | Razor | JS | Camera | Focus target |
| --- | --- | --- | --- | --- | --- |
| LOADING → TITLE | `initialize` resolved | set screen | `setPresentation('title', insets)` | title | Primary button |
| TITLE → PLAYING (hold) | JS detects a hold on the stage during title | receives `OnRunPhase('playing')` | `startRun` with the last mode (JS-initiated; Razor confirms) | blend to follow | Body (HUD pause button is reachable by Tab) |
| MENU → PREPARING → PLAYING | [Partir] | disable choices | `selectLevel` then `startRun` | preview → follow | Body |
| PLAYING ↔ PAUSED | Esc / ‖ / visibility | `SetPaused` / `OnRunPhase` | existing `togglePause` + instant dim | frozen | [Reprendre] / pause button |
| PAUSED → PHOTO | button / P | hide pause | `enterPhoto` | photo | Photo toolbar |
| PLAYING → RESULTS | finish or confirmed end | `OnRunFinished(summary)` | results staging | results | [Repartir] after staging |
| Any → ERROR | load, select or start exception | existing `_loadError` path | — | — | [Réessayer] |

Keyboard ownership:
- JS listens globally today (A15/A3). The rule becomes: `setPresentation` tells JS whether a Razor modal is open.
- While a modal is open, Escape is left to Razor (close settings, back) and jump keys are ignored.
- During `play`, the existing rules hold (ISS-010/020 behaviour preserved).
- In `title`, Space starts the hold only when focus is not on a control (the existing `isTyping` logic).

---

## 6. Implementation phases, ownership and dependencies

**Precondition:** H2-000 (runtime split) is merged and behaviour-identical. Until then, nothing here touches `Journey.razor.js`.

| Phase | Scope | Owner(s) | Files | Depends on | Exit gate |
| --- | --- | --- | --- | --- | --- |
| **P1 Foundations and fixes** (highest value, lowest risk) | Tokens, self-hosted fonts and SVG icons.<br>DOM HUD (`Hud.js` sink swap) with safe zones A/B/C.<br>**ISS-023 fix** (portrait zone B at the top) and the landscape-phone fix.<br>JS-bound touch button: pointer capture, no `pointerleave` cancel, position setting.<br>Destructive buttons moved into pause.<br>Settings store in JS, with migration of the `journey-volume-*` keys.<br>Persistent live region; pause focus trap. | UiAgent (Razor, CSS, Hud.js, Settings.js); GameDirector (facade exports, cache bumps); CameraAgent (portrait lead + rider band + `riderScreen` snapshot) | `Pages/Journey/Journey.razor`<br>`wwwroot/Css/Journey.css` (tokens + @font-face)<br>new `wwwroot/Css/JourneyHud.css`<br>`wwwroot/js/journey/runtime/Hud.js`<br>new `runtime/Settings.js`<br>new `wwwroot/fonts/journey/*`<br>new `wwwroot/img/journey/icons.svg` | H2-000; CameraAgent slot in the runtime | §8 benchmarks B1–B5 pass; `npm run test:journey` green; screenshots at 5 viewports × 4 biomes |
| **P2 Screen system and menus** | `JourneyScreen` state machine.<br>Loading overlay with JS stages.<br>Title (static camera first), mode select, biome select (Libre/Zen), settings panel (all tabs; accessibility CSS modes). | UiAgent; GameDirector (`initialize` extension, `setPresentation` stub) | new `Components/Journey/{JourneyTitle,JourneyModeSelect,JourneyLevelSelect,JourneySettings,JourneyPause,JourneyLoading}.razor`<br>new `wwwroot/Css/JourneyMenus.css`<br>`Journey.razor` becomes a thin host | P1; `progression-story.md` for mode semantics (Zen rules) | Keyboard-only walkthrough; VoiceOver smoke; no regression in the GAME-003 selection race tests |
| **P3 Live presentation** | Attract ride, camera modes (title, menu, preview, showcase, intro), camera blends, intro sequence, chapter title card, menu audio mix, 30 fps menu cap. | CameraAgent (camera module), GameplayAgent (attract flag in the simulation), AudioAgent/MusicAgent (menu mix), UiAgent (intro and title UI) | runtime camera module, runtime simulation module (attract), `Music.js`/audio module, `Components/Journey/JourneyIntro.razor` | P2; narration text from `progression-story.md` | B3 frame time at title within 5 % of gameplay; the menu cap measurably lowers GPU time on the low tier |
| **P4 Results and photo** | Staged results with breakdown; photo mode (camera, ambiances, capture, IndexedDB thumbnails). | UiAgent (results UI, `PhotoMode.js` UI), GameplayAgent (score breakdown, coast-to-stop), CameraAgent (results/photo modes), EnvironmentAgent (saturation uniform, optional time scrub) | new `Components/Journey/JourneyResults.razor`<br>new `runtime/PhotoMode.js`<br>environment/pipeline module (uniform only) | P3 | Capture works on WebGPU **and** the WebGL2 fallback; no circuit traffic for images |
| **P5 Meta screens and accessibility completion** | Chapter select, collection (+ showcase camera, cosmetics hook), missions, credits.<br>Remapping and hold/toggle; subtitles; assist options. | UiAgent; ProgressionAgent (data contracts); GameplayAgent (input map, toggle semantics, assist parameters); AnimationAgent/AssetAgent (cosmetics) | new `Components/Journey/{JourneyChapters,JourneyCollection,JourneyMissions,JourneyCredits}.razor`, input module in the runtime | `progression-story.md`, `mechanics.md` | Remap conflict tests; toggle-mode cancel never launches (ISS-002 semantics); subtitle timing matches audio |
| **P6 Cleanup** | Retire `Update(...)` and the Razor `Press/Release/CancelInput`; remove the old CSS blocks; restyle the reconnect UI (optional). | GameDirector + UiAgent | `Journey.razor`, `Journey.css`, facade | P1–P5 | Zero `Update` calls during play (B1) |

Serialization rules:
- UiAgent never edits runtime modules owned by GameplayAgent, CameraAgent or PerformanceAgent.
- `Hud.js`, `Settings.js` and `PhotoMode.js` are UI-owned. Their **call sites** in the runtime loop are wired by GameDirector.
- CSS cache version bumps (`Journey.css?v=`) and JS import version bumps are done by GameDirector (as in previous cycles).

---

## 7. Risks

| ID | Risk | Mitigation |
| --- | --- | --- |
| R1 | Interop surface churn collides with the H2-000 split and with other waves | Additive exports only, shims kept until P6, one GameDirector-approved facade diff per phase |
| R2 | Title and menus render the full scene all the time, so mobile heat and battery suffer | Solid panels with no `backdrop-filter`; menu 30 fps cap; RenderQuality pixel ratio; static-frame fallback on the low tier (render once, then only on change) |
| R3 | Blazor owning or removing JS-owned nodes causes lost HUD or exceptions | Unconditional empty `@ref` roots; never put them inside `@if`; test through screen changes and reconnects |
| R4 | WebGPU canvas capture: there is no `preserveDrawingBuffer`, so reading after present may be blank | Render and read in the same task, or use a render-target readback (`readRenderTargetPixelsAsync`) on WebGPU; test the WebGL2 fallback separately |
| R5 | Photo pan exposes unstreamed or disposed chunks | Clamp to the streamed range; optionally pin current chunks while in photo mode (PerformanceAgent approves the memory cost) |
| R6 | Screen-reader chatter or silence | One persistent throttled live region; numerics `aria-hidden`; summary on pause and results |
| R7 | Keyboard conflicts: Escape in nested modals, Space on focused buttons launching jumps | Modal flag via `setPresentation`; keep the ISS-010/020 rules; add remap restrictions (no Tab, Enter or Escape) |
| R8 | Hold-to-start on the title triggers accidentally when the player only meant to scroll the sheet in portrait | Hold must start on the scene area, not the sheet; 0.6 s fill with a visible line; cancel on pointer move >12 px |
| R9 | French strings at 150 % text overflow zone B into the protected area | Max 2 lines then shortened copy variants; automated overlap check at 150 % |
| R10 | Content screens (chapters, collection, missions) block on `progression-story.md` | UI data contracts render any N items; ship P1–P4 without them |
| R11 | Settings migration loses the user's volumes | Migrate once, keep the old keys read-only for one release, and unit-test `Settings.js` in Node |
| R12 | Switching render mode to WASM is tempting but site-wide | Out of scope; GameDirector decision only if the P1 benchmarks still show circuit-bound issues |
| R13 | Fonts: CDN removal elsewhere is not ours, and subsets may miss glyphs (œ, «», ’) | Subset Latin + Latin-1 + General Punctuation; visual check of all copy |
| R14 | Art-direction drift toward the reference games' look | Rule: type and line only, no landscape or character silhouettes in the UI, screenshot review by ArtDirectionAgent per phase (the GAME-019 lesson) |

---

## 8. Benchmarks required before claiming UX improvements

Record baselines **before P1** on the current build, with the same Release publish and a fresh Chromium profile, as in previous perf passes.

| ID | Metric | Method | Target |
| --- | --- | --- | --- |
| B1 | JS→.NET HUD calls per second during play | Wrap `DotNetObjectReference.invokeMethodAsync` in the debug build and count over 60 s of the dunes act | Now ≈≤4.8/s (computed); after P1: 0 during play |
| B2 | Touch jump input latency | `performance.now()` at `pointerdown` vs at `state.pressed=true` (debug), button path vs canvas path, over localhost and a throttled network (e.g. 100 ms RTT) | Button path ≤ canvas path + 1 frame |
| B3 | Frame time and draw calls: title vs gameplay vs menus open | Existing `snapshot().render`; 1280×720 and 390×844 emulation | Title ≤ gameplay + 5 %; no `backdrop-filter` over the canvas |
| B4 | HUD/rider overlap | Playwright script, 5 viewports × 4 biomes × {fork, skyway, lower route, reward notice}: HUD rects vs `snapshot().riderScreen` protected area | 0 intersections (baseline expected to fail at 390×844 and 844×390) |
| B5 | Contrast | Automated sampling of text rects over the canvas pixels (worst sky) + token pairs | ≥4.5:1 body, ≥3:1 for ≥24 px, in all biomes and times of day |
| B6 | Keyboard-only and screen-reader walkthrough | Title → mode → biome → play → pause → settings → results → photo | Every action reachable; focus always visible; no lost focus |
| B7 | DOM HUD cost | Performance panel: scripting + style/layout per frame during play | ≤0.3 ms/frame on desktop; no forced layouts |

---

## 9. Summary for GameDirector
- **Adopt the play-frame contract and the DOM HUD first (P1).** It fixes ISS-023, the landscape-phone overlap and touch-button latency, and removes ≈5 interop calls/s. It changes no gameplay.
- The presentation language is « Ligne d'horizon »:
  - Fraunces, Space Grotesk and Atkinson Hyperlegible (all OFL, self-hosted);
  - per-biome tokens taken from the level JSON;
  - semantic colours that never rely on hue alone;
  - compositor-only motion that honours the OS reduced-motion setting;
  - an original SVG icon set.
- Menus stay in Razor behind one screen state machine. The title, results and photo modes need CameraAgent camera modes and a GameplayAgent attract flag.
- Content screens (chapters, collection, missions, narration) render data contracts that `progression-story.md` fills in.
