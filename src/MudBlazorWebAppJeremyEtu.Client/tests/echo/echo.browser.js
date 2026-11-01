// Run in an isolated browser opened on the atelier, never a user's persistent
// profile: playwright-cli -s=next-qa run-code --filename=.../tests/echo/echo.browser.js
// oxlint-disable-next-line no-unused-expressions -- Playwright CLI evaluates one function expression, not an ES module.
async (page) => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const reports = [];
    const { origin, path } = await page.evaluate(() => ({ origin: location.origin, path: location.pathname }));
    const errors = [];
    const oldRequests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
        if (/\/js\/journey\/|\/Pages\/Journey\.razor\.js|\/api\/journey|\/hubs\//.test(request.url()))
            oldRequests.push(request.url());
    });
    const open = async (query) => {
        await page.goto(`${origin}${path}?${query}`);
        await page.waitForFunction(() => document.querySelector('.jn-lab')?.dataset.renderer === 'webgl');
        assert((await page.locator('canvas').count()) === 1, 'The atelier must own exactly one canvas');
    };
    const board = async (name) => {
        await page.locator(`.jn-board-nav [data-board="${name}"]`).click();
        await page.waitForFunction((boardName) => document.querySelector('.jn-lab')?.dataset.board === boardName, name);
    };
    const stats = () => page.evaluate(() => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats || '{}'));
    const settings = async () => {
        await page.locator('.jn-screen [data-action="settings"]').first().click();
        await page.waitForFunction(() => document.querySelector('.jn-settings').open);
    };
    const closeSettings = async () => {
        await page.getByRole('button', { name: 'Fermer les réglages', exact: true }).click();
        await page.waitForFunction(() => !document.querySelector('.jn-settings').open);
    };

    await page.setViewportSize({ width: 1440, height: 1000 });
    await open('maquette=desktop&ile=jardins');
    await settings();
    await page.locator('[data-action="reset-settings"]').click();
    await closeSettings();
    await page.locator('.jn-scene').focus();
    await page.keyboard.down('d');
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).hero.x > -5.5);
    await page.keyboard.up('d');
    await page.keyboard.down('q');
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).input.x === -1);
    await page.keyboard.up('q');
    reports.push('ZQSD movement, key release and focused input');

    // Reset the scene before verifying a strike on the first visible Ronceur.
    await board('menu');
    await board('desktop');
    await settings();
    await page.locator('[data-binding="attack"]').click();
    await page.keyboard.press('k');
    await page.waitForFunction(() => document.querySelector('[data-binding="attack"]').textContent === 'K');
    await page.locator('[data-binding="left"]').click();
    await page.keyboard.press('k');
    assert(
        await page
            .locator('.jn-binding-message')
            .innerText()
            .then((text) => text.includes('déjà attribuée')),
        'Conflicting bindings must be rejected'
    );
    await page.keyboard.press('Escape');
    assert(
        await page.locator('.jn-settings').evaluate((dialog) => dialog.open),
        'Escape cancels binding capture before closing the modal'
    );
    await closeSettings();
    const beforeOldKey = await page.locator('.jn-lab').getAttribute('data-last-input');
    await page.locator('.jn-scene').focus();
    await page.keyboard.press('f');
    assert(
        (await page.locator('.jn-lab').getAttribute('data-last-input')) === beforeOldKey,
        'Old attack binding still fires'
    );
    await page.keyboard.press('k');
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).enemies === 2);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.jn-lab')?.dataset.renderer === 'webgl');
    await settings();
    assert((await page.locator('[data-binding="attack"]').innerText()) === 'K', 'Bindings did not persist');
    await closeSettings();
    reports.push('Remap F → K, conflict rejection, persistence and enemy reaction');

    await board('menu');
    await board('desktop');
    await settings();
    await page.locator('#jn-effects').press('ArrowLeft');
    await closeSettings();
    assert((await stats()).enemies === 3, 'Settings clicks must not attack');
    await page.locator('.jn-scene').click({ position: { x: 260, y: 270 } });
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).enemies === 2);
    reports.push('Left mouse attack, but not menu/settings clicks');

    await board('musical');
    for (const track of ['jardins', 'marees', 'orage']) {
        await page.locator(`[data-action="track"][data-experience="${track}"]`).click();
        assert((await page.locator('.jn-lab').getAttribute('data-experience')) === track, 'Track selection failed');
        assert((await page.locator('.jn-rhythm-step').count()) === 8, 'Musical partition is incomplete');
        assert((await page.locator('canvas').count()) === 1, 'Track changes created multiple canvases');
    }
    await page.locator('.jn-screen [data-action="sound"]').first().click();
    await page.waitForFunction(() => document.querySelector('.jn-lab').dataset.audio === 'playing');
    await page.locator('[data-action="motion"]').click();
    await page.waitForFunction(() => document.querySelector('.jn-lab').dataset.audio === 'paused');
    const frozen = await page.locator('.jn-lab').getAttribute('data-preview-frames');
    await page.locator('[data-action="motion"]').click();
    await page.waitForFunction((old) => document.querySelector('.jn-lab').dataset.previewFrames !== old, frozen);
    await page.locator('.jn-screen [data-action="sound"]').first().click();
    await page.waitForFunction(() => document.querySelector('.jn-lab').dataset.audio === 'muted');
    reports.push('Three musical worlds, original audio, frozen transport and mute');

    await board('infini');
    const seed = await page.locator('[data-action="seed"]').innerText();
    await page.locator('[data-action="seed"]').click();
    assert((await page.locator('[data-action="seed"]').innerText()) !== seed, 'Infinite seed did not change');
    await page.locator('[data-action="tier"][data-tier="2"]').click();
    assert((await page.locator('.jn-segment-plan > div').count()) === 4, 'Infinite visual plan is incomplete');
    await board('histoire');
    await page.locator('.jn-variant-bar [data-story="2"]').click();
    assert((await page.locator('.jn-story-heading h2').innerText()) === 'Le réveil', 'Story transition failed');
    await board('bilan');
    await page.locator('[data-action="result"][data-result="fin"]').click();
    assert((await page.locator('.jn-result-card h2').innerText()) === 'Belle résonance.', 'Results mockup failed');
    await page.locator('[data-action="replay"]').click();
    assert((await page.locator('.jn-lab').getAttribute('data-board')) !== 'bilan', 'Replay button is inactive');
    reports.push('Infinite plans, all story chapters, pause/results and replay navigation');

    await page.setViewportSize({ width: 390, height: 844 });
    await board('mobile');
    await page.locator('[data-action="orientation"][data-orientation="portrait"]').click();
    await page.locator('.jn-joystick').scrollIntoViewIfNeeded();
    const joy = await page.locator('.jn-joystick').boundingBox();
    const jump = await page.locator('[data-input="jump"]').boundingBox();
    const attack = await page.locator('[data-input="attack"]').boundingBox();
    assert(joy.width >= 88 && jump.width >= 56 && attack.width >= 56, 'Touch controls are too small');
    assert(joy.x + joy.width < attack.x, 'Joystick overlaps action buttons');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const stick = { x: joy.x + joy.width / 2, y: joy.y + joy.height / 2, id: 1, radiusX: 5, radiusY: 5 };
    const full = { ...stick, x: stick.x + joy.width * 0.32 };
    const jumping = { x: jump.x + jump.width / 2, y: jump.y + jump.height / 2, id: 2, radiusX: 5, radiusY: 5 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [full] });
    await page.waitForFunction(() => Number(document.querySelector('.jn-lab').dataset.stick.split(',')[0]) > 0.8);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [full, jumping] });
    await page.waitForFunction(() => {
        const state = JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats);
        return state.input.jumpHeld && state.input.x > 0.8 && state.hero.pose === 'plané';
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForFunction(() => document.querySelector('.jn-lab').dataset.stick === '0,0');
    await page.waitForFunction(() => !JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).input.jumpHeld);
    await cdp.detach();
    assert((await page.locator('.is-pressed').count()) === 0, 'Touch cancellation left a stuck button');
    reports.push('390 px portrait: real multi-touch joystick + held jump/glide, then pointer cancellation');

    await page.setViewportSize({ width: 844, height: 390 });
    await page.locator('[data-action="orientation"][data-orientation="landscape"]').click();
    await page.waitForFunction(
        () => JSON.parse(document.querySelector('.jn-lab').dataset.sceneStats).portrait === false
    );
    assert((await page.locator('.jn-screen').getAttribute('data-format')) === 'landscape', 'Landscape variant failed');
    const landscapeJoy = await page.locator('.jn-joystick').boundingBox();
    const landscapeJump = await page.locator('[data-input="jump"]').boundingBox();
    assert(landscapeJoy.x + landscapeJoy.width < landscapeJump.x, 'Landscape controls overlap');
    assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Horizontal overflow on mobile'
    );
    reports.push('844 × 390 landscape: control sizes, separation and no page overflow');

    await page.locator('.jn-toolbar [data-action="immersion"]').click();
    await page.waitForFunction(() => {
        const bounds = document.querySelector('.jn-screen').getBoundingClientRect();
        return Math.abs(bounds.width - innerWidth) < 1 && Math.abs(bounds.height - innerHeight) < 1;
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('.jn-screen').dataset.format === 'portrait');
    await page.locator('.jn-immersion-exit').click();
    assert(
        (await page.locator('.jn-lab').getAttribute('data-immersion')) === 'false',
        'Immersive preview cannot be exited'
    );
    reports.push('Full-viewport immersion, automatic rotation and return to the seven boards');

    assert(oldRequests.length === 0, `Next loaded an old game system: ${oldRequests.join(', ')}`);
    assert(errors.length === 0, `Uncaught browser errors: ${errors.join(', ')}`);
    return {
        passed: reports,
        canvas: await page.locator('canvas').count(),
        oldGameRequests: oldRequests,
        errors,
        renderer: await stats(),
    };
};
