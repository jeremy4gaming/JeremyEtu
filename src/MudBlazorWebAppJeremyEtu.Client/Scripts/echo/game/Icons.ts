// Inline SVG icons of the Echo game shell.
// All interpolated text comes from the local catalogue or normalized numbers.
// No response, query-string or storage text is inserted as HTML.
export const icon = (name: string, className = ''): string => {
    const paths: Record<string, string> = {
        back: '<path d="m14 5-7 7 7 7M7 12h13"/>',
        play: '<path d="m9 5 10 7-10 7z"/>',
        pause: '<path d="M8 5v14M16 5v14"/>',
        settings:
            '<path d="M4 7h8m5 0h3M4 12h3m5 0h8M4 17h10m5 0h1"/><circle cx="14.5" cy="7" r="2"/><circle cx="9.5" cy="12" r="2"/><circle cx="16.5" cy="17" r="2"/>',
        sound: '<path d="M4 9v6h4l4 4V5L8 9zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
        mute: '<path d="M4 9v6h4l4 4V5L8 9zM17 9l5 6m0-6-5 6"/>',
        shard: '<path d="m12 3 5 9-5 9-5-9z"/>',
        jump: '<path d="M12 18V5m-5 5 5-5 5 5M5 21h14"/>',
        strike: '<path d="M5 14V9a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v6l-4 6H9l-4-7Z"/><path d="M9 10v3m4-5v5m4-3v3M3 4 1 2m18 2 2-2"/>',
        glide: '<path d="M3 12c5-9 13-9 18 0l-9-3-9 3ZM12 9v10m-4 0h8"/>',
        run: '<circle cx="15" cy="5" r="2"/><path d="m5 10 5-3 5 4 5 1m-8-3-2 6-5 5m5-5 6 2 1 4"/>',
        down: '<path d="M12 3v14m-5-5 5 5 5-5M5 21h14"/>',
        arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
        close: '<path d="m6 6 12 12M6 18 18 6"/>',
        circle: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
        link: '<path d="m9 15 6-6m-8 4-2 2a4 4 0 0 0 6 6l3-3m-3-12 2-2a4 4 0 0 1 6 6l-3 3"/>',
        book: '<path d="M3 5c4-2 7-1 9 1 2-2 5-3 9-1v14c-4-2-7-1-9 1-2-2-5-3-9-1zM12 6v14"/>',
        leaf: '<path d="M5 19C0 8 10 3 21 3c0 12-5 20-16 16Zm0 0L17 7"/>',
        reset: '<path d="M4 10a8 8 0 1 1 1 9M4 4v6h6"/>',
        left: '<path d="m14 5-7 7 7 7"/>',
        right: '<path d="m10 5 7 7-7 7"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
        expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
        check: '<path d="m5 12 4 4L19 6"/>',
        infinity: '<path d="M12 12C4-1-4 15 5 17c3 1 5-2 7-5 8-13 16 3 7 5-3 1-5-2-7-5Z"/>',
        mobile: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4"/>',
        desktop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/>',
        heart: '<path d="M12 21s-8.5-5.4-8.5-11.2A4.6 4.6 0 0 1 12 7.4a4.6 4.6 0 0 1 8.5 2.4C20.5 15.6 12 21 12 21Z"/>',
        star: '<path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z"/>',
        key: '<path d="M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z"/>',
        music: '<path d="M9 17V5l11-2v12M9 8l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
    };
    return `<svg class="jn-icon ${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] ?? paths['circle']}</svg>`;
};
