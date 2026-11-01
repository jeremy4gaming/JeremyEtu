// Parcours navigateur de la course Immersive : lancement, pause, reprise, fin de tentative.
// Lancer dans une session isolée :
//   playwright-cli -s=immersive-qa run-code --filename=tests/immersive-race.browser.js
// oxlint-disable-next-line no-unused-expressions -- Playwright CLI evaluates one function expression, not an ES module.
async (page) => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    const { origin } = await page.evaluate(() => ({ origin: location.origin }));
    await page.goto(`${origin}/immersive`);
    await page.getByRole('button', { name: /lancer la course/i }).waitFor();

    await page.getByRole('button', { name: /lancer la course/i }).click();
    await page.waitForFunction(() => document.querySelector('.immersive-root')?.classList.contains('playing'));

    // Espace maintenu : le jeu traite un saut continu tant que la touche est enfoncée.
    await page.evaluate(() =>
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }))
    );

    await page.locator('button[aria-label="Pause"]:visible').first().click();
    await page.waitForFunction(
        () => document.body.innerText.includes('Pause') && document.querySelector('button[aria-label="Reprendre"]')
    );

    await page.locator('button[aria-label="Reprendre"]:visible').first().click();
    await page.waitForFunction(() => document.body.innerText.includes('Reprise'));

    await page.evaluate(() =>
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true }))
    );
    await page.waitForFunction(() => document.body.innerText.includes('FIN DE TENTATIVE'), null, { timeout: 25000 });

    assert(errors.length === 0, `Erreurs de page pendant la course : ${errors.join(' | ')}`);
    return { paused: true, resumed: true, ended: true, errors: errors.length };
};
