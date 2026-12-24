// Light or dark: the system decides, until the visitor uses the button of the header. The server reads the cookie
// and sends the page in the chosen theme (Components/SiteTheme.cs).
const COOKIE = 'jl-theme';
const YEAR = 31_536_000;

export function startThemeButton() {
    const button = document.querySelector('[data-theme-button]');
    const root = document.documentElement;
    const systemDark = matchMedia('(prefers-color-scheme: dark)');
    const system = () => (systemDark.matches ? 'dark' : 'light');

    const paintBrowser = () => {
        const color = getComputedStyle(root).backgroundColor;
        for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = color;
    };

    const change = () => {
        const next = (root.dataset['theme'] ?? system()) === 'dark' ? 'light' : 'dark';
        // Back to the theme of the system: the page follows it again.
        const follows = next === system();
        if (follows) delete root.dataset['theme'];
        else root.dataset['theme'] = next;
        document.cookie = `${COOKIE}=${follows ? '' : next}; path=/; max-age=${follows ? 0 : YEAR}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
        paintBrowser();
    };

    button?.addEventListener('click', () => {
        if ('startViewTransition' in document) document.startViewTransition(change);
        else change();
    });
    systemDark.addEventListener('change', paintBrowser);
}
