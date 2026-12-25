import { test } from './own-site.ts';
import { expect, expectUsable, WIDTHS } from './site.ts';

test('Immersive: choose a course, race the robots, pause, crash, try again and find the record', async ({
    page,
    site,
}) => {
    // Alone there: the robots stay at home when another browser plays the same course.
    await page.goto(`${site.url}/immersive`);
    await page.locator('.im-level', { hasText: 'Sunrise Hop' }).click();
    await expect(page.locator('.im-course h2')).toHaveText('Sunrise Hop');
    await expect(page.locator('.im-level')).toHaveCount(6);

    await page.getByRole('button', { name: 'Jouer' }).click();
    await expect(page.locator('.im-race li small', { hasText: 'robot' })).toHaveCount(3);
    const hud = page.locator('.im-hud');
    const percent = page.locator('.im-percent');
    await expect(percent).not.toHaveText('0 %');
    // Nobody jumps, so a run soon ends: started again, it is paused at once, however slow the machine.
    await page.keyboard.press('r');
    await page.keyboard.press('p');
    await expect(page.locator('.im-pause')).toBeVisible();
    const paused = await percent.textContent();
    await page.waitForTimeout(700);
    await expect(percent).toHaveText(paused!);
    await hud.getByRole('button', { name: 'Reprendre' }).click();

    // The first obstacle ends the run.
    const crash = page.locator('.im-crash');
    await expect(crash).toBeVisible({ timeout: 60_000 });
    await expect(hud.getByRole('button', { name: 'Pause' })).toBeDisabled();
    // The robots go on without the player, and the ranking follows them.
    const lastRobot = page.locator('.im-race li', { hasText: 'Vega' }).locator('b');
    await expect(lastRobot).not.toHaveText((await lastRobot.textContent())!);
    // The options open over the crash, and nothing pushes the game aside.
    await hud.getByRole('button', { name: 'Options' }).click();
    await page.getByRole('button', { name: 'Fermer les options' }).click();
    const scrolled = await page.locator('.immersive-root').evaluate((root) => {
        root.scrollLeft = 200;
        return root.scrollLeft;
    });
    expect(scrolled).toBe(0);
    await crash.getByRole('button', { name: 'Réessayer' }).click();
    await expect(page.locator('.im-attempt')).toHaveText('Essai 3');
    await expect(crash).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Changer de course' }).click();
    await expect(page.locator('.im-course')).toContainText(/Record\s:\s\d+\s%/);
});

test('Immersive: the chosen name is there at the next visit', async ({ page }) => {
    await page.goto('/immersive');
    const name = page.getByRole('textbox');
    await name.fill('Testeur');
    await name.press('Tab');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('immersive-name'))).toBe('Testeur');
    // .NET is still arriving in the background, and Firefox complains when it is cut.
    await page.waitForFunction(() => localStorage.getItem('blazor-resource-hash'));
    await page.reload();
    await expect(name).toHaveValue('Testeur');
});

for (const width of WIDTHS) {
    test(`Immersive: the menu and the options, ${width} pixels wide`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/immersive');
        await expect(page.getByRole('button', { name: 'Jouer' })).toBeEnabled();
        await expectUsable(page);
        await page.getByRole('button', { name: 'Options' }).click();
        await expect(page.getByRole('heading', { name: 'Options' })).toBeVisible();
        await expectUsable(page);
    });
}
