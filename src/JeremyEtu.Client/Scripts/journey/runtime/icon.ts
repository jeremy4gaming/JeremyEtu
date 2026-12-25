/** The icons that the script draws itself: the strokes are those of the page (Components/IconShape.cs). */
const PATHS = {
    back: 'M15 5l-7 7 7 7',
    jump: 'M12 17V5M7 10l5-5 5 5M4 20.5h16',
    pause: 'M9 6v12M15 6v12',
    photo: 'M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    settings: 'M4 8h8M18 8h2M15 5v6M4 16h2M12 16h8M9 13v6',
};

/** As markup, always beside its label. */
export const icon = (name: keyof typeof PATHS) =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}" /></svg>`;
