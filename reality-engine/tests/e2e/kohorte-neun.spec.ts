import { expect, test, type Page, type TestInfo } from '@playwright/test';

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__KOHORTE__']>['snapshot']>>;

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const s = window.__KOHORTE__?.snapshot();
    if (!s) throw new Error('debug snapshot unavailable');
    return s;
  });

async function openGame(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  await page.goto('/?renderer=webgl2&quality=medium&debug=1');
  await page.waitForFunction(() => window.__KOHORTE__?.ready === true || window.__KOHORTE__?.error, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__KOHORTE__?.error ?? null), 'engine reported a fatal error').toBeNull();
  await expect(page.locator('#loading')).toBeHidden();
  return errors;
}

async function startMission(page: Page): Promise<void> {
  await page.locator('#start-mission').click();
  await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play');
  await expect(page.locator('#hud')).toBeVisible();
}

/** Attach a screenshot; with KOHORTE_SHOTS=<dir> also write it there for manual review. */
async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const dir = process.env['KOHORTE_SHOTS'];
  const body = await page.screenshot(dir ? { path: `${dir}/${name}.png` } : {});
  await testInfo.attach(name, { body, contentType: 'image/png' });
}

/** Wait until the game has rendered `n` more frames. */
async function frames(page: Page, n: number): Promise<void> {
  const start = (await snapshot(page)).frames;
  await page.waitForFunction((f) => (window.__KOHORTE__?.snapshot()?.frames ?? 0) >= f, start + n, { timeout: 60_000 });
}

test.describe('Kohorte Neun II – Mission 1 on the Reality Engine', () => {
  test('boots into the briefing with squad, enemies and WebGL 2', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    const s = await snapshot(page);
    expect(s.backend).toBe('webgl2');
    expect(s.tier).toBe('medium');
    expect(s.state).toBe('menu');
    expect(s.enemiesAlive).toBe(14);
    expect(s.squad.map((m) => m.name)).toEqual(['Kessel', 'Funke']);
    await expect(page.locator('#ov')).toContainText('Verlorenes Signal');
    await frames(page, 5);
    await shot(page, testInfo, 'menu');
    expect(errors).toEqual([]);
  });

  test('plays: move, shoot, squad follows, HUD updates', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await startMission(page);
    await expect(page.locator('#otx')).toHaveText('Erreicht das Notsignal');

    const before = await snapshot(page);
    await page.keyboard.down('KeyW');
    await page.waitForFunction((x) => (window.__KOHORTE__?.snapshot()?.player.x ?? 0) > x + 3, before.player.x, { timeout: 60_000 });
    await page.keyboard.up('KeyW');
    const moved = await snapshot(page);
    // Initial view faces +X (yaw π/2), so W walks east.
    expect(Math.abs(moved.player.z - before.player.z)).toBeLessThan(1.5);

    // Squad keeps formation behind the player.
    await frames(page, 30);
    const follow = await snapshot(page);
    for (const m of follow.squad) expect(Math.hypot(m.x - follow.player.x, m.z - follow.player.z)).toBeLessThan(8);

    // Firing consumes ammunition and spawns impact particles.
    await page.evaluate(() => window.__KOHORTE__?.debug?.fire(true));
    await page.waitForFunction(() => (window.__KOHORTE__?.snapshot()?.player.ammo ?? 30) <= 25, null, { timeout: 60_000 });
    await page.evaluate(() => window.__KOHORTE__?.debug?.fire(false));
    const fired = await snapshot(page);
    expect(fired.particles).toBeGreaterThan(0);
    await expect(page.locator('#amm')).not.toHaveText('30 / 30');

    // Taking damage drains the shield first.
    await page.evaluate(() => window.__KOHORTE__?.debug?.damagePlayer(20));
    const hurt = await snapshot(page);
    expect(hurt.player.shield).toBeLessThan(60);
    expect(hurt.player.hp).toBe(100);

    await frames(page, 5);
    await shot(page, testInfo, 'gameplay');
    expect(errors).toEqual([]);
  });

  test('pause and resume', async ({ page }) => {
    await openGame(page);
    await startMission(page);
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'pause');
    await expect(page.locator('#ov')).toContainText('Kohorte wartet');
    await page.locator('#resume').click();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play');
  });

  test('mission flow: relay → clear the zone → shuttle → outro', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await startMission(page);
    const debug = (fn: string, ...args: number[]): Promise<void> =>
      page.evaluate(([name, a]) => {
        const api = window.__KOHORTE__?.debug as unknown as Record<string, (...v: number[]) => void> | null;
        if (!api) throw new Error('debug API missing');
        api[name as string]!(...(a as number[]));
      }, [fn, args] as const);

    await debug('teleport', 1110 / 20, 420 / 20);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.objectiveIndex === 1);
    await frames(page, 10);
    await shot(page, testInfo, 'relay');

    await debug('killAll');
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.objectiveIndex === 2);
    expect((await snapshot(page)).kills).toBe(14);

    await debug('teleport', 2270 / 20, 1270 / 20 - 3);
    await debug('look', 0, 0.05);
    await frames(page, 10);
    await shot(page, testInfo, 'shuttle');
    await debug('teleport', 2270 / 20, 1270 / 20);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'win', null, { timeout: 60_000 });
    await expect(page.locator('#ov')).toContainText('Ein Relais im Dreck');
    await expect(page.locator('#ov')).toContainText('Feinde ausgeschaltet: 14');
    expect(errors).toEqual([]);
  });

  test('visual tour: squad and enemies up close', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await startMission(page);
    const api = (code: string): Promise<void> => page.evaluate(code);
    // Order the squad to hold a point a few metres ahead, then look at them.
    await api('window.__KOHORTE__.debug.look(Math.PI / 2, -0.3)');
    await frames(page, 3);
    await page.keyboard.press('KeyQ');
    await expect(page.locator('#ord')).toHaveText('Position halten');
    await api('window.__KOHORTE__.debug.look(Math.PI / 2, -0.12)');
    await page.waitForFunction(() => {
      const s = window.__KOHORTE__?.snapshot();
      return !!s && s.squad.every((m) => Math.hypot(m.x - s.player.x - 5.4, m.z - s.player.z) < 2.5);
    }, null, { timeout: 60_000 });
    await frames(page, 20);
    await shot(page, testInfo, 'squad');
    // Close to the first trooper patrol.
    await api('window.__KOHORTE__.debug.teleport(35, 18); window.__KOHORTE__.debug.look(Math.PI / 2, -0.05)');
    await frames(page, 15);
    await shot(page, testInfo, 'enemies');
    const s = await snapshot(page);
    expect(s.activeMeshes).toBeGreaterThan(10);
    expect(errors).toEqual([]);
  });

  test('combat: enemies engage, squad fights back, grenades explode', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await startMission(page);
    // Walk the whole squad into contact with the first patrol (trooper at 41 m / 19 m).
    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(34, 22));
    await page.waitForFunction(() => (window.__KOHORTE__?.snapshot()?.bolts ?? 0) > 0, null, { timeout: 60_000 });
    await page.evaluate(() => window.__KOHORTE__?.debug?.look(Math.PI / 2 + 0.3, -0.05));
    await page.keyboard.press('KeyG');
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.player.grenades === 2);
    await frames(page, 20);
    await shot(page, testInfo, 'combat');
    await page.waitForFunction(() => (window.__KOHORTE__?.snapshot()?.kills ?? 0) > 0, null, { timeout: 80_000 });
    const s = await snapshot(page);
    expect(s.enemiesAlive).toBeLessThan(14);
    expect(errors).toEqual([]);
  });
});
