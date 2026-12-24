// Every browser test also fails when a page throws, complains in the console or asks for a file that does not exist.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test as base, expect, type Page } from '@playwright/test';
import type { AxeResults } from 'axe-core';

export { expect };

/** What Firefox writes by itself: a page left with its socket open, and a transition between two pages it does not show. */
const NOISE =
    /can’t establish a connection to the server at ws|connection to ws\S+ was interrupted|Skipped ViewTransition/;

export const test = base.extend<{ complaints: string[] }>({
    complaints: [
        async ({ page }, use) => {
            const complaints: string[] = [];
            page.on('pageerror', (error) => complaints.push(`threw: ${error.message}`));
            page.on('console', (message) => {
                const text = message.text();
                if (message.type() === 'error' && !NOISE.test(text)) complaints.push(`console: ${text}`);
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
