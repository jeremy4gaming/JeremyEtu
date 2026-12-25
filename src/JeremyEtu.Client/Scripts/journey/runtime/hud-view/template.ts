// The DOM of the HUD, written once into `.journey-hud-root`. On screen: the score, the line of what comes next and the
// pause at the top; one line of message and the last trick under them; the button that jumps, for a finger only.
import { icon } from '../icon.ts';

const mark = (index: number) => `<i class="hz-way-mark" data-ref="mark${index}" hidden></i>`;

export const TEMPLATE = `
<div class="hz-hud" aria-hidden="true">
  <div class="hz-run" data-ref="run">
    <div class="hz-score">
      <p class="hz-tally"><b data-ref="count"></b><span data-ref="beside"></span></p>
      <p class="hz-flow" data-ref="flow"><span class="hz-gauge"><i></i></span><span data-ref="flowLabel"></span></p>
    </div>
    <p class="hz-combo" data-ref="combo" hidden><b data-ref="chain"></b><span class="hz-gauge"><i data-ref="grace"></i></span></p>
  </div>
  <div class="hz-way" data-ref="way" hidden>
    <div class="hz-way-line"><i class="hz-way-fill"></i>${mark(0)}${mark(1)}${mark(2)}<i class="hz-way-head"></i></div>
    <span data-ref="wayLabel"></span>
  </div>
  <p class="hz-message" data-ref="message" hidden><small data-ref="messageLead"></small><span data-ref="messageText"></span></p>
  <p class="hz-trick" data-ref="trick"><b data-ref="trickName"></b><span data-ref="trickDetail"></span></p>
  <ul class="hz-goals" data-ref="goals"><li data-ref="goal0"></li><li data-ref="goal1"></li><li data-ref="goal2"></li></ul>
  <p class="hz-hazard" data-ref="hazard" hidden><b data-ref="hazardLabel"></b></p>
</div>
<p class="visually-hidden" data-ref="live" role="status"></p>
<button type="button" class="round hz-pause" data-ref="pause" aria-label="Pause" title="Pause (Échap)">${icon('pause')}</button>
<button type="button" class="hz-jump" data-ref="touch" tabindex="-1">${icon('jump')}<span class="is-idle">Sauter</span><span class="is-held">Plonger</span><span class="is-air">Figure</span></button>`;
