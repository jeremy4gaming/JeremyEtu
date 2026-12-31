import { expect, expectUsable, test, WIDTHS } from './site.ts';

const PAGES = ['/', '/echo', '/sous-le-capot', '/a-propos', '/mentions-legales', '/hors-ligne'];

for (const path of PAGES) {
    for (const colorScheme of ['light', 'dark'] as const) {
        test(`${path} in ${colorScheme} fits a phone and a desk, for everyone`, async ({ page }) => {
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await page.goto(path);
            for (const width of WIDTHS) {
                await page.setViewportSize({ width, height: 900 });
                await expectUsable(page);
            }
        });
    }
}

test('the theme chosen by hand is kept from page to page, before the first paint', async ({ page }) => {
    await page.goto('/');
    const paper = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    const light = await paper();
    await page.getByRole('button', { name: 'Changer de thème' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.goto('/a-propos');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await paper()).not.toBe(light);
    await page.getByRole('button', { name: 'Changer de thème' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    expect(await paper()).toBe(light);
});

test('the way down passes every project, ends in depth, and gives the game back at the top', async ({ page }) => {
    await page.goto('/');
    const drawing = page.locator('.sheet');
    const jump = page.locator('[data-relief-jump]');
    await expect(jump).toBeVisible();
    for (const name of ['Echo', 'Immersive', 'Atelier dessin', 'Sous le capot', 'Horizons']) {
        await page.getByRole('heading', { name, exact: true }).scrollIntoViewIfNeeded();
        await expect(drawing).toHaveClass(/is-down/);
    }
    await expect(drawing).toHaveClass(/is-deep/);
    await page.evaluate(() => scrollTo(0, 0));
    await expect(drawing).not.toHaveClass(/is-down/);
    await expect(jump).toBeVisible();
});

test('on a phone, the menu opens, leads somewhere and closes with Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const menu = page.locator('#menu');
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.getByRole('button', { name: 'Menu' }).click();
    await menu.getByRole('link', { name: 'À propos' }).click();
    await expect(page).toHaveURL('/a-propos');
});

test('an unknown address says so, with a way out', async ({ page, complaints }) => {
    const response = await page.goto('/nexiste-pas');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
    // The browser itself reports the page that does not exist.
    complaints.length = 0;
});
