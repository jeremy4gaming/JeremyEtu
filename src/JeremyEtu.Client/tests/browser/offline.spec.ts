import { test } from './own-site.ts';
import { expect } from './site.ts';

test('a game opened once is played again without the server, on a course never opened', async ({
    page,
    site,
    complaints,
}) => {
    await page.goto(`${site.url}/immersive`);
    await page.locator('.im-level', { hasText: 'Sunrise Hop' }).click();
    await expect(page.locator('.im-course h2')).toHaveText('Sunrise Hop');
    // The time to play a little: .NET arrives in the background, and the worker takes the rest once the visitor has left.
    await page.waitForFunction(() => localStorage.getItem('blazor-resource-hash'));
    const needed = (await page.locator('body').getAttribute('data-next-visit'))!.split(' ');
    await page.goto(`${site.url}/a-propos`);
    const missing = () =>
        page.evaluate(async (files) => {
            const copies = await Promise.all(
                (await caches.keys()).map(async (name) => (await caches.open(name)).keys())
            );
            const kept = new Set(copies.flat().map(({ url }) => new URL(url).pathname));
            const levels = [...kept].filter((path) => path.startsWith('/api/immersive/levels/')).length;
            return { files: files.filter((file) => !kept.has(file)), levels: 18 - levels };
        }, needed);
    await expect.poll(missing).toEqual({ files: [], levels: 0 });

    // From here, the ranking and the other players are missing, and the browser says so.
    complaints.length = 0;
    await site.stop();
    await page.goto(`${site.url}/immersive`);
    await page.locator('.im-world').last().click();
    await page.locator('.im-level').last().click();
    await page.getByRole('button', { name: 'Jouer' }).click();
    await expect(page.locator('.im-percent')).not.toHaveText('0 %');
    await page.goto(`${site.url}/jamais-vue`);
    await expect(page.getByRole('main')).toContainText('réseau');
    const network = /network|fetch|load|connect|socket/i;
    expect(complaints.filter((text) => !network.test(text))).toEqual([]);
    complaints.length = 0;
});

for (const [part, address] of [
    ['its first connection', '**/_blazor/**'],
    ['the script of Blazor', '**/_framework/blazor.web*'],
] as const) {
    test(`a game that opens without ${part} says so, and can start again`, async ({ page, complaints }) => {
        await page.route(address, (route) => route.abort());
        await page.goto('/immersive');
        const again = page.getByRole('button', { name: 'Recharger la page' });
        await expect(again).toBeVisible();

        await page.unroute(address);
        await again.click();
        await expect(page.getByRole('button', { name: 'Jouer' })).toBeEnabled();
        await expect(again).toBeHidden();
        // The cut, and the downloads that the new start stopped halfway.
        complaints.length = 0;
    });
}
