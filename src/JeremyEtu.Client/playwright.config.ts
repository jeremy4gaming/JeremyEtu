// Opens the published site in real browsers: npm run test:browser.
import { defineConfig, devices } from '@playwright/test';
import { siteOn } from './tests/browser/server.ts';

const PORT = 5199;
const baseURL = `http://localhost:${PORT}`;
const ci = Boolean(process.env['CI']);
// The CI has no graphics card: there, only Chrome draws the games, slowly, and one test at a time has all the processor.
const others = ci ? { testIgnore: /(?:horizons|immersive|offline|together)\.spec/ } : {};

export default defineConfig({
    testDir: 'tests/browser',
    outputDir: '../../artifacts/browser',
    reporter: ci ? [['github'], ['list']] : 'list',
    forbidOnly: ci,
    timeout: ci ? 600_000 : 120_000,
    expect: { timeout: ci ? 60_000 : 20_000 },
    ...(ci && { workers: 1 }),
    use: { baseURL, trace: 'retain-on-failure' },
    projects: [
        { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
        { name: 'firefox', use: devices['Desktop Firefox'], ...others },
        { name: 'safari', use: devices['Desktop Safari'], ...others },
    ],
    webServer: { command: 'dotnet JeremyEtu.dll', url: `${baseURL}/health`, ...siteOn(PORT) },
});
