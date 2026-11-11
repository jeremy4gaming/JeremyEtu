// Loaded synchronously in <head>, before first paint: applies the stored theme and
// mirrors it into a cookie so the server can prerender the same theme on the first response.
(() => {
    const key = 'jl-theme';

    const writeCookie = (value: string): void => {
        const secure = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `${key}=${value}; path=/; max-age=31536000; SameSite=Lax${secure}`;
    };

    try {
        const stored = localStorage.getItem(key);
        if (stored === 'light' || stored === 'dark') {
            document.documentElement.dataset['theme'] = stored;
            if (document.cookie.indexOf(`${key}=`) === -1) {
                writeCookie(stored);
            }
        }
    } catch {
        /* storage blocked: keep the default theme */
    }

    window.jlTheme = {
        get: () => {
            try {
                return localStorage.getItem(key);
            } catch {
                return null;
            }
        },
        set: (value: string) => {
            try {
                localStorage.setItem(key, value);
            } catch {
                /* optional */
            }
            writeCookie(value);
            document.documentElement.dataset['theme'] = value;
        },
    };
})();
