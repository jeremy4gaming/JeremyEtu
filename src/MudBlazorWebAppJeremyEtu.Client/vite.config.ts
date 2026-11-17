import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// One bundle per page, written next to the other static assets. Blazor imports
// `./dist/<name>.js` (fingerprinted by the static web assets pipeline); shared code
// such as Three.js goes to content-hashed chunks, so the previous hand-made version
// query strings and the CDN import map are no longer needed.
export default defineConfig({
    publicDir: false,
    // Relative base: chunks are resolved next to the entry that loads them (/dist/chunks/...).
    base: './',
    build: {
        outDir: 'wwwroot/dist',
        emptyOutDir: true,
        target: 'es2022',
        chunkSizeWarningLimit: 1300,
        rollupOptions: {
            input: {
                journey: source('Scripts/entries/journey.ts'),
                echo: source('Scripts/entries/echo.ts'),
                immersive: source('Scripts/entries/immersive.ts'),
                draw: source('Scripts/entries/draw.ts'),
                'echo-standalone': source('Scripts/echo/Standalone.ts'),
                echo2: source('Scripts/echo2/Salle.ts'),
                'blazor-host': source('Scripts/host/blazor-host.ts'),
                app: source('Scripts/host/app.ts'),
                theme: source('Scripts/host/theme.ts'),
                motion: source('Scripts/host/motion.ts'),
                intro: source('Scripts/host/intro.ts'),
            },
            preserveEntrySignatures: 'strict',
            output: {
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
            },
        },
    },
});
