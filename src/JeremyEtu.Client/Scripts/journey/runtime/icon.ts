/** A symbol of the sprite of the game, as markup. The label is always written next to it. */
export const icon = (name: string) =>
    `<svg class="hz-icon" aria-hidden="true" focusable="false"><use href="#hz-i-${name}"></use></svg>`;
