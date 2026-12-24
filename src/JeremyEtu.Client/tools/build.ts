// Fills wwwroot/dist with the scripts and the style sheets of the site (npm run build).
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { BuildEnvironmentOptions } from 'vite';

export const GAMES = ['journey', 'immersive'] as const;
export const PAGES = ['site', 'home', 'hood', 'worker', 'draw'] as const;
export const STYLES = ['site', 'home', 'hood', 'draw', ...GAMES] as const;

const source = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const scripts = (names: readonly string[]) =>
    Object.fromEntries(names.map((name) => [name, source(`Scripts/entries/${name}.ts`)]));

const bundle = (options: BuildEnvironmentOptions) =>
    build({
        configFile: false,
        publicDir: false,
        root: source('.'),
        // Chunks and fonts are found next to the file that loads them.
        base: './',
        build: {
            outDir: source('wwwroot/dist'),
            emptyOutDir: false,
            target: 'es2023',
            // Browsers that know light-dark(), nesting and view transitions: the style sheets are kept as written.
            cssTarget: ['chrome133', 'safari18.4', 'firefox140'],
            chunkSizeWarningLimit: 1300,
            ...options,
        },
    });

/** The two games together, because they share Three.js and SignalR. */
const buildGames = () =>
    bundle({
        emptyOutDir: true,
        rolldownOptions: {
            input: scripts(GAMES),
            preserveEntrySignatures: 'strict',
            output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/shared-[hash].js' },
        },
    });

/** The script of a page: a single file, without the parts of the games that it does not use. */
const buildPage = (name: string) =>
    bundle({
        rolldownOptions: {
            input: scripts([name]),
            preserveEntrySignatures: 'strict',
            output: { entryFileNames: '[name].js', codeSplitting: false },
        },
    });

/** .NET gives a fingerprint to the style sheets, but does not see the fonts they load: these get theirs here. */
const buildStyles = () =>
    bundle({
        rolldownOptions: {
            input: Object.fromEntries(STYLES.map((name) => [name, source(`Styles/${name}.css`)])),
            output: {
                hashCharacters: 'base36', // No dash: AssetUrls.cs takes the name of a font from the start of its file name.
                assetFileNames: ({ names: [name] }) =>
                    name?.endsWith('.css') ? 'styles/[name][extname]' : 'assets/[name]-[hash][extname]',
            },
        },
    });

if (import.meta.main) {
    await buildGames(); // First: it empties the folder.
    await buildStyles();
    for (const name of PAGES) await buildPage(name); // The last file tells MSBuild that all of them are there.
}
