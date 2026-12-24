import type { Page } from '@playwright/test';
import { expect, expectUsable, test, WIDTHS } from './site.ts';

/** Starts the voyage, waits for its first metre, and gives what reads the distance. */
async function ride(page: Page) {
    await page.goto('/journey');
    await page.getByRole('button', { name: 'Commencer le voyage' }).click({ timeout: 60_000 });
    const distance = page.locator('[data-ref="distance"]');
    const metres = async () => Number((await distance.textContent())!.replace(/\D/g, ''));
    await expect.poll(metres, { timeout: 60_000 }).toBeGreaterThan(0);
    return metres;
}

test('Horizons: start the voyage, gain ground, pause, resume and leave', async ({ page }) => {
    const metres = await ride(page);
    await page.keyboard.down('Space');
    await page.waitForTimeout(400);
    await page.keyboard.up('Space');

    await page.keyboard.press('Escape');
    const pause = page.getByRole('dialog', { name: 'Pause' });
    await expect(pause).toBeVisible();
    const stopped = await metres();
    await page.waitForTimeout(700);
    expect(await metres()).toBe(stopped);
    await pause.getByRole('button', { name: 'Reprendre le voyage' }).click();
    await expect.poll(metres, { timeout: 60_000 }).toBeGreaterThan(stopped);

    await page.keyboard.press('Escape');
    await pause.getByRole('link', { name: 'Retour à l’accueil' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('applications web');
});

test('Horizons: frame a photo from the pause, save it, and go back to the pause', async ({ page }) => {
    await ride(page);
    await page.keyboard.press('Escape');
    const pause = page.getByRole('dialog', { name: 'Pause' });
    await pause.getByRole('button', { name: 'Mode photo' }).click();
    await expect(page.getByRole('heading', { name: 'Mode photo' })).toBeFocused();
    await expect(pause).toBeHidden();
    await expectUsable(page);

    const status = page.locator('.hz-photo-status');
    await page.getByRole('button', { name: 'Encre' }).click();
    await expect(status).toHaveText('Ambiance : Encre.');
    await expect(page.getByRole('button', { name: 'Encre' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('g');
    await expect(status).toHaveText('Repères des tiers affichés.');
    await page.keyboard.press('h');
    const show = page.getByRole('button', { name: 'Afficher les commandes' });
    await expect(show).toBeFocused();
    await show.click();
    await expect(page.getByRole('button', { name: 'Masquer' })).toBeFocused();

    const download = page.waitForEvent('download');
    await page.keyboard.press('c');
    expect((await download).suggestedFilename()).toMatch(/^horizons-[a-z-]+-\d{8}-\d{6}\.png$/);
    await expect(status).toContainText('Photo enregistrée');

    await page.keyboard.press('Escape');
    await expect(pause.getByRole('button', { name: 'Mode photo' })).toBeFocused();
    await expect(page.locator('.hz-photo')).toHaveCount(0);
});

for (const width of WIDTHS) {
    test(`Horizons: every screen of the menu, ${width} pixels wide`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/journey');
        await expect(page.getByRole('button', { name: 'Commencer le voyage' })).toBeEnabled({ timeout: 60_000 });
        await expectUsable(page);
        await page.getByRole('button', { name: 'Menu' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Horizons' })).toBeVisible();
        await expectUsable(page);
        for (const screen of ['Choisir un mode', 'Missions', 'Collection']) {
            await page.getByRole('button', { name: screen }).click();
            await expect(page.getByRole('heading', { level: 1, name: screen })).toBeVisible();
            await expectUsable(page);
            await page.getByRole('button', { name: /Retour/ }).click();
        }
        await page.getByRole('button', { name: 'Réglages' }).click();
        await expect(page.getByRole('group', { name: 'Réglages' })).toBeVisible();
        await expectUsable(page);
    });
}
