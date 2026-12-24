// Two visitors in the same game, each in a browser of their own: does each see the other come, play and leave?
import type { Page } from '@playwright/test';
import { test } from './own-site.ts';
import { expect } from './site.ts';

test('Immersive: two players race each other', async ({ page: ada, browser, site }) => {
    const visitor = await browser.newContext();
    const zoe = await visitor.newPage();
    const choose = async (page: Page, name: string) => {
        await page.goto(`${site.url}/immersive`);
        await page.locator('.im-level', { hasText: 'Sunrise Hop' }).click();
        await expect(page.locator('.im-course h2')).toHaveText('Sunrise Hop');
        await page.getByRole('textbox').fill(name);
        await page.getByRole('textbox').press('Tab');
    };
    await choose(ada, 'Ada');
    await choose(zoe, 'Zoé');
    await expect(ada.locator('.im-course')).toContainText('Un autre joueur est sur cette course');

    for (const page of [zoe, ada]) {
        await page.getByRole('button', { name: 'Jouer' }).click();
        await expect(page.locator('.im-attempt')).toHaveText('Essai 1');
        // Nobody jumps, so a run soon ends: started again, it is paused at once, however slow the machine.
        await page.keyboard.press('r');
        await page.keyboard.press('p');
        await expect(page.locator('.im-pause')).toBeVisible();
    }
    const racers = ada.locator('.im-race li');
    await expect(racers.filter({ hasText: 'Zoé' })).toBeVisible();
    await expect(racers.filter({ hasText: 'Ada (toi)' })).toBeVisible();

    await visitor.close();
    await expect(racers.filter({ hasText: 'Zoé' })).toHaveCount(0);
    await expect(racers.filter({ hasText: 'Ada (toi)' })).toBeVisible();
});

test('Horizons: two travelers know that they are both on their way', async ({ page: ada, browser, site }) => {
    const visitor = await browser.newContext();
    const zoe = await visitor.newPage();
    const leave = async (page: Page) => {
        await page.goto(`${site.url}/journey`);
        await page.getByRole('button', { name: 'Commencer le voyage' }).click({ timeout: 60_000 });
    };
    await Promise.all([leave(ada), leave(zoe)]);
    const online = ada.locator('[data-ref="online"]');
    await expect(online).toHaveText('2', { timeout: 60_000 });

    await visitor.close();
    await expect(online).toHaveText('1');
});
