import { readFile } from 'node:fs/promises';
import { expect, test } from './site.ts';

test('the workshop: draw a part, set a length, undo, find it again and export it at its real size', async ({
    page,
}) => {
    await page.goto('/draw');
    await page.locator('.draw-sheet-shell.ready').waitFor();
    await page.getByRole('button', { name: 'Nouvelle pièce' }).click();
    const sheet = page.getByRole('application', { name: 'Feuille de dessin' });
    const box = (await sheet.boundingBox())!;
    for (const [x, y] of [
        [0.3, 0.3],
        [0.6, 0.3],
        [0.6, 0.6],
        [0.3, 0.3],
    ] as const) {
        await sheet.click({ position: { x: box.width * x, y: box.height * y } });
    }
    const total = page.locator('.draw-totals dd').first();
    await expect(page.locator('.draw-totals dt').first()).toHaveText('Périmètre');

    const first = page.getByRole('spinbutton', { name: 'AB' });
    const before = await first.inputValue();
    const drawn = (await total.textContent())!;
    await first.fill('120');
    await first.press('Tab');
    await expect(total).not.toHaveText(drawn);
    const perimeter = (await total.textContent())!;
    await page.getByRole('button', { name: 'Annuler' }).click();
    await expect(total).toHaveText(drawn);
    await expect(first).toHaveValue(before);
    await page.getByRole('button', { name: 'Rétablir' }).click();
    await expect(total).toHaveText(perimeter);

    await page.reload();
    await expect(total).toHaveText(perimeter);
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'SVG' }).click(),
    ]);
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toMatch(/^<svg[^>]+width="[\d.]+mm"/);
    expect(svg).toContain('120');
});
