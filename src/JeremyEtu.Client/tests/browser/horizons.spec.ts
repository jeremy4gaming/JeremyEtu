import type { Page } from '@playwright/test';
import { expect, expectUsable, test, WIDTHS } from './site.ts';

const leave = (page: Page) => page.getByRole('button', { name: 'Partir' });
const pauseOf = (page: Page) => page.getByRole('dialog', { name: 'Pause' });

/** The title screen, once the landscape is there. */
async function openTitle(page: Page) {
    await page.goto('/journey');
    await expect(leave(page)).toBeEnabled({ timeout: 60_000 });
}

/** Starts a run of Libre with the keyboard, and gives what reads its distance. */
async function ride(page: Page) {
    await openTitle(page);
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Libre' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    const metres = async () => Number((await page.locator('[data-ref="beside"]').textContent())!.replace(/\D/g, ''));
    await expect.poll(metres, { timeout: 60_000 }).toBeGreaterThan(20);
    return metres;
}

test('Horizons: the prologue, the first steps of the Voyage, a pause and a halt', async ({ page }) => {
    await openTitle(page);
    await leave(page).click();
    await expect(page.getByRole('heading', { name: 'Ysé' })).toBeFocused();
    await expectUsable(page);
    await leave(page).click();
    const line = page.locator('[data-ref="way"]');
    const way = () => line.evaluate((element) => Number((element as HTMLElement).style.getPropertyValue('--at')));
    await expect.poll(way, { timeout: 60_000 }).toBeGreaterThan(0);

    await page.keyboard.press('Escape');
    const pause = pauseOf(page);
    await expect(pause).toBeFocused();
    await expectUsable(page);
    const stopped = await way();
    await page.waitForTimeout(700);
    expect(await way()).toBe(stopped);
    await pause.getByRole('button', { name: 'Reprendre' }).click();
    await expect.poll(way, { timeout: 60_000 }).toBeGreaterThan(stopped);

    await page.keyboard.press('Escape');
    await pause.getByRole('button', { name: 'Faire halte' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chapitre I, Le départ');
    await expectUsable(page);
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('link', { name: 'Quitter Horizons' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('applications web');
});

test('Horizons: a run of Libre with the keyboard alone, from the title to the next run', async ({ page }) => {
    const metres = await ride(page);
    const pause = pauseOf(page);
    await page.keyboard.press('Escape');
    await expect(pause).toBeVisible();
    const stopped = await metres();
    await page.keyboard.press('r');
    await expect(pause).toBeHidden();
    await expect.poll(metres).toBeLessThan(stopped);

    await page.keyboard.press('Escape');
    await pause.getByRole('button', { name: 'Terminer' }).press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Fin de la course');
    await expect(page.getByRole('button', { name: 'Encore une' })).toBeVisible();
    await expectUsable(page);
    await page.keyboard.press('Space');
    await expect.poll(metres, { timeout: 60_000 }).toBeGreaterThan(0);
    await expect(page.locator('.journey')).toHaveAttribute('data-screen', 'play');
});

test('Horizons: frame a photo from the pause, save it, and go back to the pause', async ({ page }) => {
    await ride(page);
    await page.keyboard.press('Escape');
    const pause = pauseOf(page);
    await expect(pause).toBeVisible();
    await page.keyboard.press('p');
    await expect(page.getByRole('heading', { name: 'Mode photo' })).toBeFocused();
    await expect(pause).toBeHidden();
    await expectUsable(page);

    const status = page.locator('.hz-photo-status');
    await page.getByRole('button', { name: 'Encre' }).click();
    await expect(status).toHaveText('Ambiance : Encre.');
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
    await expect(pause).toBeFocused();
    await expect(page.locator('.hz-photo')).toHaveCount(0);
});

for (const width of WIDTHS) {
    test(`Horizons: the title and its panels, ${width} pixels wide`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openTitle(page);
        await expectUsable(page);

        await page.getByRole('button', { name: /^Carnet/ }).click();
        await expect(page.getByRole('heading', { name: 'Carnet' })).toBeFocused();
        await expectUsable(page);
        for (const part of ['Objets', 'Succès', 'Records']) {
            await page.locator('summary', { hasText: part }).click();
            await expectUsable(page);
        }
        await page.keyboard.press('Escape');
        await expect(page.getByRole('heading', { name: 'Carnet' })).toBeHidden();

        // In the largest text, the title and the panel still fit.
        await page.getByRole('button', { name: 'Réglages' }).click();
        await page.getByText('150 %').click();
        await expect(page.locator('.journey')).toHaveAttribute('data-text', '150');
        await expectUsable(page);
        await page.getByRole('button', { name: 'Fermer' }).click();
        await expectUsable(page);
    });
}
