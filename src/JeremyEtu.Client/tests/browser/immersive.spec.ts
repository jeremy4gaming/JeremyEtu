import type { Page } from '@playwright/test';
import { test } from './own-site.ts';
import { expect, expectUsable, WIDTHS } from './site.ts';

/** The menu, once the engine answers. */
async function openMenu(page: Page, site = '') {
    await page.goto(`${site}/immersive`);
    await expect(page.getByRole('button', { name: 'Jouer' })).toBeEnabled();
}

test('Immersive: choose a course, race the robots, pause, crash and find the record', async ({ page, site }) => {
    // Alone there: the robots stay at home when another browser plays the same course.
    await openMenu(page, site.url);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.im-course h2')).toHaveText('Sunrise Hop');

    await page.keyboard.press('Space');
    const percent = page.locator('.im-run strong');
    await expect(percent).toHaveText(/[1-9]/);
    await expect(page.locator('.im-runner')).toHaveCount(4);
    // Nobody jumps, so a run soon ends: started again, it is paused at once, however slow the machine.
    await page.keyboard.press('r');
    await page.keyboard.press('p');
    await expect(page.getByRole('heading', { name: 'Pause' })).toBeVisible();
    const paused = await percent.textContent();
    await page.waitForTimeout(700);
    await expect(percent).toHaveText(paused!);
    await page.getByRole('button', { name: 'Reprendre' }).click();

    // The first obstacle ends the run, and nothing starts without the player.
    const again = page.getByRole('button', { name: 'Réessayer' });
    await expect(again).toBeVisible({ timeout: 60_000 });
    // The robots go on, and the track follows them.
    const robot = page.locator('.im-runner').first();
    const place = await robot.getAttribute('style');
    await expect(robot).not.toHaveAttribute('style', place!);
    // A panel opens over the crash, and closes on it.
    await page.getByRole('button', { name: 'Options' }).click();
    await expect(page.getByRole('heading', { name: 'Options' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Options' })).toBeHidden();
    await again.click();
    await expect(page.locator('.im-run span')).toHaveText('Essai 3');

    // Whoever plays does not have to ask for the next try.
    await page.keyboard.press('Space');
    await expect(page.locator('.im-run span')).toHaveText('Essai 4', { timeout: 60_000 });
    await page.keyboard.press('p');
    await page.getByRole('button', { name: 'Courses' }).click();
    await expect(page.locator('.im-facts')).toContainText(/Record\s:\s\d+\s%/);
});

test.describe(() => {
    // It would bring the real course.
    test.use({ serviceWorkers: 'block' });

    test('Immersive: the end of a course leads to the next one', async ({ page, site }) => {
        // Six beats on flat ground: nobody has to jump.
        const ground = { type: 'Ground', x: -10, y: -5, width: 80, height: 5 };
        const level = {
            id: 'nebula-run',
            name: 'Nebula Run',
            difficulty: 1,
            theme: 'neon',
            length: 24,
            objects: [ground],
        };
        await page.route('**/api/immersive/levels/nebula-run', (route) => route.fulfill({ json: level }));
        // The server plays the run again on the real course: this one does not go into the ranking.
        await page.route('**/api/immersive/scores', (route) => route.fulfill({ json: {} }));
        // Alone there as well: nobody else crosses the line first.
        await openMenu(page, site.url);
        await page.getByRole('button', { name: 'Jouer' }).click();
        await expect(page.getByRole('heading', { name: 'Gagné !' })).toBeVisible({ timeout: 60_000 });
        await expectUsable(page);
        await page.getByRole('button', { name: 'Course suivante' }).click();
        await expect(page.locator('.im-run strong')).toBeVisible();
        await page.keyboard.press('p');
        await expect(page.locator('.im-halt')).toContainText('Sunrise Hop');
    });
});

test('Immersive: the chosen name and the last course are there at the next visit', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Storm Line' }).click();
    await page.locator('.im-owner').click();
    const name = page.getByRole('textbox', { name: 'Pseudo' });
    await name.fill('Testeur');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('immersive-name'))).toBe('Testeur');
    // .NET is still arriving in the background, and Firefox complains when it is cut.
    await page.waitForFunction(() => localStorage.getItem('blazor-resource-hash'));
    await page.reload();
    await expect(page.locator('.im-owner')).toContainText('Testeur');
    await expect(page.locator('.im-course h2')).toHaveText('Storm Line');
});

for (const width of WIDTHS) {
    test(`Immersive: the menu and its panels, ${width} pixels wide`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openMenu(page);
        await expectUsable(page);
        for (const [button, title] of [
            [page.locator('.im-owner'), 'Ton cube'],
            [page.getByRole('button', { name: 'Classement' }), 'Classement'],
            [page.getByRole('button', { name: 'Options' }), 'Options'],
        ] as const) {
            await button.click();
            await expect(page.getByRole('heading', { name: title })).toBeVisible();
            await expectUsable(page);
            await page.getByRole('button', { name: 'Fermer' }).click();
        }
    });
}
