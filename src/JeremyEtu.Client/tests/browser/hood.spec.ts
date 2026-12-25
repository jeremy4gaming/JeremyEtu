import { expect, test } from './site.ts';

test('« Sous le capot »: the server plays the course again and only believes the button', async ({ page }) => {
    // The course comes just after the page.
    const course = page.waitForResponse(/\/api\/immersive\/levels\//);
    await page.goto('/sous-le-capot');
    await course;
    const send = page.getByRole('button', { name: 'Envoyer au serveur' });
    const verdict = page.locator('[data-verdict]');
    await send.click();
    await expect(verdict).toContainText('il enregistrerait 100 %');
    await expect(verdict).toContainText('au même endroit, au dernier chiffre');

    await page.getByRole('button', { name: 'Annoncer 100 %' }).click();
    await send.click();
    await expect(verdict).toContainText('La course s’arrête à');
});
