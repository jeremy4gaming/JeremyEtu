// Two visitors in the same game, each in a browser of their own: does each see the other come, play and leave?
import type { Page } from '@playwright/test';
import { test } from './own-site.ts';
import { expect } from './site.ts';

test('Immersive: two players race each other', async ({ page: ada, browser, site }) => {
    const visitor = await browser.newContext();
    const zoe = await visitor.newPage();
    for (const page of [ada, zoe]) {
        await page.goto(`${site.url}/immersive`);
        await page.getByRole('button', { name: 'Sunrise Hop' }).click();
        await expect(page.locator('.im-course h2')).toHaveText('Sunrise Hop');
    }
    await expect(ada.locator('.im-facts')).toContainText('Un autre joueur est là');

    for (const page of [zoe, ada]) {
        await page.getByRole('button', { name: 'Jouer' }).click();
        // Nobody jumps, so a run soon ends: it is paused once it has left the start line.
        await expect(page.locator('.im-run strong')).toHaveText(/[1-9]/);
        await page.keyboard.press('p');
        await expect(page.getByRole('heading', { name: 'Pause' })).toBeVisible();
    }
    // On the track of Ada: herself, Zoé, and the robots, who start when nobody else is running.
    const runners = ada.locator('.im-runner');
    await expect(runners).toHaveCount(5);

    await visitor.close();
    await expect(runners).toHaveCount(4);
});

test('Horizons: two travelers know that they are both on their way', async ({ page: ada, browser, site }) => {
    const visitor = await browser.newContext();
    const zoe = await visitor.newPage();
    const leave = async (page: Page) => {
        await page.goto(`${site.url}/journey`);
        const button = page.getByRole('button', { name: 'Partir' });
        await button.click({ timeout: 60_000 });
        await expect(page.getByRole('heading', { name: 'Ysé' })).toBeVisible();
        await button.click();
        await expect(page.locator('.journey')).toHaveAttribute('data-screen', 'play', { timeout: 60_000 });
    };
    await Promise.all([leave(ada), leave(zoe)]);
    // The pause tells it, as it was when it opened.
    const pause = ada.getByRole('dialog', { name: 'Pause' });
    const told = async () => {
        await ada.keyboard.press('Escape');
        const words = await pause.textContent();
        await ada.keyboard.press('Escape');
        await expect(pause).toBeHidden();
        return words;
    };
    await expect.poll(told, { timeout: 60_000 }).toContain('2 voyageurs en route');

    await visitor.close();
    await expect.poll(told).not.toContain('en route');
});
