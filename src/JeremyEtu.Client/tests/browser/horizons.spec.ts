import { expect, expectUsable, test, WIDTHS } from './site.ts';

test('Horizons: start the voyage, gain ground, pause, resume and leave', async ({ page }) => {
    await page.goto('/journey');
    await page.getByRole('button', { name: 'Commencer le voyage' }).click({ timeout: 60_000 });
    const distance = page.locator('[data-ref="distance"]');
    const metres = async () => Number((await distance.textContent())!.replace(/\D/g, ''));
    await expect.poll(metres, { timeout: 60_000 }).toBeGreaterThan(20);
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
