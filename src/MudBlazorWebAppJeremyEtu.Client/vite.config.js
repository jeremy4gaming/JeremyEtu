import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const source = path => fileURLToPath(new URL(path, import.meta.url));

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
        chunkSizeWarningLimit: 2500,
        rollupOptions: {
            input: {
                journey: source('Scripts/entries/journey.js'),
                echo: source('Scripts/entries/echo.js'),
                immersive: source('Scripts/entries/immersive.js'),
                draw: source('Scripts/entries/draw.js'),
                'echo-standalone': source('Scripts/echo/Standalone.js')
            },
            preserveEntrySignatures: 'strict',
            output: {
                entryFileNames: '[name].js',
                chunkFileNames: 'chunks/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]'
            }
        }
    }
});
