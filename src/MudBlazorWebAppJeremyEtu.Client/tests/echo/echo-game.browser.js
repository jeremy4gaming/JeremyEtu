// Playwright CLI script for the playable gallery. Run in an isolated session:
// playwright-cli -s=next-game open http://localhost:5191/echo --browser=chrome
// playwright-cli -s=next-game --raw run-code --filename=.../tests/echo/echo-game.browser.js
// oxlint-disable-next-line no-unused-expressions -- Playwright CLI evaluates one function expression, not an ES module.
async (page) => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const passed = [];
    const errors = [];
    const legacy = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
        if (/\/js\/journey\/|\/Pages\/Journey\.razor\.js|\/api\/journey|\/hubs\//.test(request.url()))
            legacy.push(request.url());
    });
    const { origin, path } = await page.evaluate(() => ({ origin: location.origin, path: location.pathname }));
    const state = () => page.evaluate(() => JSON.parse(document.querySelector('.jn-game').dataset.state));
    const ready = () => page.waitForFunction(() => document.querySelector('.jn-game')?.dataset.ready === 'true');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${origin}${path}`);
    await ready();
    await page.evaluate(() => localStorage.removeItem('journey-next:prototype-settings:v1'));
    await page.reload();
    await ready();
    assert((await page.locator('canvas').count()) === 1, 'exactly one canvas');
    assert((await state()).mode === 'hub', 'the page opens on the playable gallery');

    await page.locator('.jg-stage').focus();
    await page.keyboard.down('d');
    await page.waitForFunction(
        () => JSON.parse(document.querySelector('.jn-game').dataset.state).nearPortal === 'jardins'
    );
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).x > 9.3);
    await page.keyboard.up('d');
    assert((await state()).mode === 'hub', 'walking under a painting does not enter it');
    assert(
        (await page.locator('[data-field="portal-title"]').innerText()) === 'Les jardins suspendus',
        'the nearby painting is announced'
    );
    await page.keyboard.down('Space');
    await page.waitForFunction(() => document.querySelector('.jn-game').dataset.level === 'jardins');
    await page.keyboard.up('Space');
    await page.waitForFunction(() => document.querySelector('.jn-game').dataset.transition === 'false');
    passed.push('ZQSD in the gallery, painting proximity, jump into the painting → Jardins');

    const before = (await state()).enemies;
    await page.keyboard.down('d');
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).nearestFoe < 1.7);
    for (let attempt = 0; attempt < 6 && (await state()).enemies === before; attempt++) {
        await page.keyboard.press('f');
        await page.waitForTimeout(220);
    }
    await page.keyboard.up('d');
    assert((await state()).enemies < before, 'the strike defeated a Ronceur');
    passed.push('F strikes and defeats the first Ronceur');

    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).grounded);
    let jumped = false;
    for (let attempt = 0; attempt < 3 && !jumped; attempt++) {
        await page.keyboard.down('d');
        await page.keyboard.down('Space');
        jumped = await page
            .waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).y > 1.5, null, {
                timeout: 2500,
            })
            .then(
                () => true,
                () => false
            );
        await page.keyboard.up('Space');
        await page.keyboard.up('d');
        if (!jumped)
            await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).grounded);
    }
    assert(jumped, 'the held jump leaves the ground');
    assert((await state()).score > 0, 'real score from collected shards / strikes');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.jg-pause').open);
    const frozen = (await state()).time;
    await page.waitForTimeout(400);
    assert((await state()).time === frozen, 'pause freezes the simulation');
    await page.locator('.jg-pause [data-action="hub"]').click();
    await page.waitForFunction(() => document.querySelector('.jn-game').dataset.level === 'hub');
    const back = await state();
    assert(back.x > 6 && back.x < 9, 'returns in front of the chosen painting');
    passed.push('jump/run, real score, pause freeze, return to the gallery');

    await page.locator('.jg-stage').click({ position: { x: 700, y: 300 } });
    await page.locator('.jg-tools [data-action="settings"]').click();
    await page.locator('[data-binding="attack"]').click();
    await page.keyboard.press('k');
    await page.waitForFunction(() => document.querySelector('[data-binding="attack"]').textContent === 'K');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.jg-settings').open);
    assert((await page.locator('[data-key="attack"]').innerText()) === 'K', 'HUD reflects remapping');
    await page.locator('.jg-tools [data-action="settings"]').click();
    await page.locator('[data-action="defaults"]').click();
    await page.keyboard.press('Escape');
    passed.push('remapping from the playable settings, then defaults');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}${path}`);
    await ready();
    const stick = await page.locator('.jg-stick').boundingBox();
    const jump = await page.locator('[data-button="jump"]').boundingBox();
    assert(stick && jump && stick.width >= 88 && jump.width >= 56, 'touch controls are visible and large enough');
    assert(stick.x + stick.width < jump.x, 'joystick and buttons do not overlap');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const center = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 1, radiusX: 5, radiusY: 5 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...center, x: center.x + stick.width * 0.32 }],
    });
    await page.waitForFunction(() => JSON.parse(document.querySelector('.jn-game').dataset.state).x > 8.5);
    const press = { x: jump.x + jump.width / 2, y: jump.y + jump.height / 2, id: 2, radiusX: 5, radiusY: 5 };
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ ...center, x: center.x + stick.width * 0.32 }, press],
    });
    await page.waitForFunction(() => document.querySelector('.jn-game').dataset.level !== 'hub', null, {
        timeout: 8000,
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await cdp.detach();
    await page.waitForFunction(() => document.querySelector('.jn-game').dataset.stick === '0,0');
    assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'no horizontal overflow on mobile'
    );
    passed.push('390 × 844: virtual joystick + jump button enter a painting; cancellation releases the stick');

    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(200);
    const landscapeStick = await page.locator('.jg-stick').boundingBox();
    const landscapeJump = await page.locator('[data-button="jump"]').boundingBox();
    assert(landscapeStick.x + landscapeStick.width < landscapeJump.x, 'landscape controls are separated');
    passed.push('844 × 390 landscape layout');

    assert(legacy.length === 0, `legacy systems requested: ${legacy.join(', ')}`);
    assert(errors.length === 0, `uncaught errors: ${errors.join(', ')}`);
    return {
        passed,
        canvas: await page.locator('canvas').count(),
        render: JSON.parse(await page.locator('.jn-game').getAttribute('data-render')),
    };
};
