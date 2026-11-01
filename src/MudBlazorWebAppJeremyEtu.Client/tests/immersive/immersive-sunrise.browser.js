// Parcours navigateur : charger Sunrise Hop, laisser la tentative finir, puis relancer depuis l'écran de fin.
// Lancer dans une session isolée :
//   playwright-cli -s=immersive-sunrise run-code --filename=tests/immersive-sunrise.browser.js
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

    await page.locator('button[aria-label^="Sunrise Hop"]').click();
    await page.waitForFunction(
        () => document.querySelector('.immersive-topbar .headline')?.textContent.trim() === 'Sunrise Hop'
    );

    await page.getByRole('button', { name: /lancer la course/i }).click();
    await page.waitForFunction(() => document.querySelector('.immersive-root')?.classList.contains('playing'));

    // Sans saut, la première difficulté de Sunrise Hop termine la tentative : l'écran de fin doit revenir.
    await page.waitForFunction(
        () => {
            const eyebrow = document.querySelector('.start-header .eyebrow')?.textContent || '';
            return (
                document.querySelector('.immersive-root')?.classList.contains('showing-overlay') &&
                /Fin de tentative|Victoire/.test(eyebrow)
            );
        },
        null,
        { timeout: 40000 }
    );

    const endEyebrow = await page.locator('.start-header .eyebrow').textContent();
    const attemptsBefore = Number(await page.locator('.hud-attempts strong').textContent());

    await page.getByRole('button', { name: /relancer la course/i }).click();
    await page.waitForFunction(() => document.querySelector('.immersive-root')?.classList.contains('playing'));
    await page.waitForFunction(
        (expected) => Number(document.querySelector('.hud-attempts strong')?.textContent) === expected,
        attemptsBefore + 1,
        { timeout: 5000 }
    );

    const level = await page.locator('.immersive-topbar .headline').textContent();
    assert(level.trim() === 'Sunrise Hop', `La relance doit rester sur Sunrise Hop, pas ${level}`);
    assert(
        (await page.locator('.immersive-root.showing-overlay').count()) === 0,
        "Le lancement doit fermer l'écran de fin"
    );
    assert(errors.length === 0, `Erreurs de page après la relance : ${errors.join(' | ')}`);
    return { endEyebrow: endEyebrow.trim(), attemptsBefore, attemptsAfter: attemptsBefore + 1, errors: errors.length };
};
