// Every browser test also fails when a page throws, complains in the console, asks for a file that does not exist or
// quietly does without something (Scripts/immersive/report.ts).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test as base, expect, type Page } from '@playwright/test';
import type { AxeResults } from 'axe-core';

export { expect };

/**
 * What Firefox writes by itself about a page that is left: its socket closes, on which Blazor was about to answer, the
 * .NET files that it was fetching for the next visit stop there, and a transition is not shown. A file that does not exist
 * is still seen, by its answer.
 */
const NOISE =
    /can’t establish a connection to the server at ws|connection to ws\S+ was interrupted|Cannot send data if the connection is not|WebSocket is not in the OPEN state|\.wasm failed 0 TypeError: NetworkError|Skipped ViewTransition/;

export const test = base.extend<{ complaints: string[] }>({
    complaints: [
        async ({ page }, use) => {
            const complaints: string[] = [];
            const complain = (from: string, text: string) => {
                if (!NOISE.test(text)) complaints.push(`${from}: ${text}`);
            };
            page.on('pageerror', (error) => complain('threw', error.message));
            page.on('console', (message) => {
                const text = message.text();
                if (message.type() === 'error' || text.startsWith('[immersive]')) complain('console', text);
            });
            page.on('response', (response) => {
                if (response.status() >= 400) complaints.push(`${response.status()}: ${response.url()}`);
            });
            await use(complaints);
            expect(complaints).toEqual([]);
        },
        { auto: true },
    ],
});

export const WIDTHS = [320, 1440];
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** What the page shows right now fits in its width and passes the accessibility rules. */
export async function expectUsable(page: Page) {
    // The new width only counts once the page is drawn again: hence the poll.
    await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page scrolls sideways')
        .toBeLessThanOrEqual(0);
    if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axe);
    const { violations } = await page.evaluate(() =>
        (window as unknown as { axe: { run: () => Promise<AxeResults> } }).axe.run()
    );
    expect(violations.map(({ id, nodes }) => [id, ...nodes.map(({ target }) => target.join(' '))])).toEqual([]);
}
