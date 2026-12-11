import { expect, test, type Page, type TestInfo } from '@playwright/test';

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__KOHORTE__']>['snapshot']>>;

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const s = window.__KOHORTE__?.snapshot();
    if (!s) throw new Error('debug snapshot unavailable');
    return s;
  });

/**
 * Functional tests run on the "low" tier: software rendering in headless Chromium
 * is slow and the extra effects add nothing there. The boot test covers "medium".
 */
async function openGame(page: Page, quality: 'low' | 'medium' = 'low'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  await page.goto(`/?renderer=webgl2&quality=${quality}&debug=1`);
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
    const errors = await openGame(page, 'medium');
    const s = await snapshot(page);
    expect(s.backend).toBe('webgl2');
    expect(s.tier).toBe('medium');
    // Medium tier (Kohorte tuning): filmic finish on; sun shafts from high up, no SSAO in the jungle.
    expect(s.effects).toEqual({ ssao: false, sunShafts: false, filmic: true });
    expect(s.state).toBe('menu');
    expect(s.enemiesAlive).toBe(14);
    expect(s.squad.map((m) => m.name)).toEqual(['Kessel', 'Funke']);
    await expect(page.locator('#ov')).toContainText('Verlorenes Signal');
    await frames(page, 5);
    await shot(page, testInfo, 'menu');
    expect(errors).toEqual([]);
  });

  test('mission 1 stands on the engine terrain: valley, ridge jungle, sky', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    const s = await snapshot(page);
    // Valley with ridges from the terrain engine, jungle from the world engine's scatter.
    expect(s.terrain.maxHeight - s.terrain.minHeight).toBeGreaterThan(6);
    expect(s.terrain.trees).toBeGreaterThan(800);
    expect(s.terrain.groundCover).toBeGreaterThan(500);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.terrain.sky === 'prefiltered', null, { timeout: 60_000 });
    await startMission(page);

    // Walk over the rolling floor: the player follows the ground, the squad too.
    const heights: number[] = [];
    for (const [x, z] of [[20, 12], [38, 55], [80, 40], [100, 15]] as const) {
      await page.evaluate(([px, pz]) => window.__KOHORTE__!.debug!.teleport(px, pz), [x, z] as const);
      await frames(page, 4);
      heights.push((await snapshot(page)).player.y);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.2);
    await page.evaluate(() => window.__KOHORTE__!.debug!.look(0.3, 0.05));
    await frames(page, 6);
    await shot(page, testInfo, 'jungle-terrain');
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

  test('mission flow: relay → clear the zone → shuttle → briefing for mission 2', async ({ page }, testInfo) => {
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
    await expect(page.locator('#next-mission')).toBeVisible();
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

/** Complete the current objective through the debug hook and wait for the next one. */
async function skip(page: Page): Promise<void> {
  const before = (await snapshot(page)).objectiveIndex;
  await page.evaluate(() => window.__KOHORTE__?.debug?.skipObjective());
  await page.waitForFunction((i) => {
    const s = window.__KOHORTE__?.snapshot();
    return !!s && (s.objectiveIndex > i || s.state === 'win');
  }, before, { timeout: 60_000 });
}

test.describe('Kohorte Neun II – campaign, music and controller', () => {
  // Whole missions in software rendering take a while.
  test.describe.configure({ timeout: 240_000 });

  test('mission 2: bunker doors open after the holds, then the briefing for mission 3', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await page.locator('#mission-2').click();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play', null, { timeout: 60_000 });
    let s = await snapshot(page);
    expect(s.missionId).toBe('kessel-3');
    expect(s.enemiesAlive).toBe(15);
    expect(s.music.theme).toBe('metal');
    await expect(page.locator('#mis')).toContainText('BUNKER KESSEL-3');
    await frames(page, 10);
    await shot(page, testInfo, 'bunker-start');

    // Reach the door console, then complete the hold: the blast door is removed.
    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(610 / 20, 800 / 20));
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.objectiveIndex === 1);
    const colliders = (await snapshot(page)).colliders;
    await page.evaluate(() => window.__KOHORTE__?.debug?.look(Math.PI / 2, 0));
    // The first wave arrives 1.5 s of game time into the hold.
    await page.waitForFunction(() => {
      const v = window.__KOHORTE__?.snapshot();
      return !!v && v.enemiesAlive + v.kills > 15;
    }, null, { timeout: 60_000 });
    await frames(page, 20);
    await shot(page, testInfo, 'bunker-hold');
    await skip(page);
    s = await snapshot(page);
    expect(s.doorsOpen).toBe(1);
    expect(s.colliders).toBe(colliders - 1);
    // The doorway is walkable now.
    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(35, 40));
    await frames(page, 5);
    expect(Math.abs((await snapshot(page)).player.x - 35)).toBeLessThan(0.6);
    await frames(page, 10);
    await shot(page, testInfo, 'bunker-door-open');

    for (let i = 0; i < 4; i++) await skip(page);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'win', null, { timeout: 60_000 });
    expect((await snapshot(page)).doorsOpen).toBe(2);
    await expect(page.locator('#ov')).toContainText('Er lebt');
    await page.locator('#next-mission').click();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.missionId === 'morrow' && window.__KOHORTE__?.snapshot()?.state === 'play', null, { timeout: 60_000 });
    expect(errors).toEqual([]);
  });

  test('mission 3: free Nadel, hold the landing zone, reach the ending', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await page.locator('#mission-3').click();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play', null, { timeout: 60_000 });
    let s = await snapshot(page);
    expect(s.missionId).toBe('morrow');
    expect(s.captive).toBe(true);
    expect(s.squad.map((m) => m.name)).toEqual(['Kessel', 'Funke']);
    await frames(page, 10);
    await shot(page, testInfo, 'camp-start');

    await skip(page); // reach the cell block
    await skip(page); // hold: the cell door opens
    expect((await snapshot(page)).doorsOpen).toBe(1);
    await page.evaluate(() => {
      window.__KOHORTE__?.debug?.teleport(105, 34);
      window.__KOHORTE__?.debug?.look(Math.PI, -0.1);
    });
    await frames(page, 15);
    await shot(page, testInfo, 'camp-cell');
    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(105, 27));
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.objectiveIndex === 3);
    s = await snapshot(page);
    expect(s.captive).toBe(false);
    expect(s.squad.map((m) => m.name)).toEqual(['Kessel', 'Funke', 'Nadel']);
    await expect(page.locator('#sqd')).toContainText('Nadel');

    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(250 / 20, 200 / 20));
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.objectiveIndex === 4);
    await page.evaluate(() => window.__KOHORTE__?.debug?.look(Math.PI / 4, 0.25));
    await frames(page, 60);
    await shot(page, testInfo, 'camp-shuttle-descends');
    await skip(page);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'win', null, { timeout: 60_000 });
    await expect(page.locator('#ov')).toContainText('Protokoll Null');
    expect((await snapshot(page)).music.theme).toBe('ending');
    await expect(page.locator('#restart-campaign')).toBeVisible();
    await shot(page, testInfo, 'ending');
    expect(errors).toEqual([]);
  });

  test('music follows the mission and the M key mutes it', async ({ page }) => {
    const errors = await openGame(page);
    await startMission(page);
    let s = await snapshot(page);
    expect(s.music).toMatchObject({ theme: 'jungle', enabled: true });
    // A fight raises the adaptive intensity.
    await page.evaluate(() => window.__KOHORTE__?.debug?.teleport(34, 22));
    await page.waitForFunction(() => (window.__KOHORTE__?.snapshot()?.music.level ?? 0) > 0.3, null, { timeout: 60_000 });
    await page.keyboard.press('KeyM');
    s = await snapshot(page);
    expect(s.music.enabled).toBe(false);
    await page.keyboard.press('KeyM');
    expect((await snapshot(page)).music.enabled).toBe(true);
    expect(errors).toEqual([]);
  });

  test('controller: start, move, aim, fire and pause with a standard gamepad', async ({ page }) => {
    // A scripted standard-mapping pad; the test changes window.__pad between frames.
    await page.addInitScript(() => {
      const pad = {
        id: 'Test Pad (STANDARD GAMEPAD)',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      };
      (window as unknown as { __pad: typeof pad }).__pad = pad;
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    });
    const errors = await openGame(page);
    const press = async (button: number, on: boolean): Promise<void> =>
      page.evaluate(([b, v]) => {
        const pad = (window as unknown as { __pad: { buttons: Array<{ pressed: boolean; value: number }> } }).__pad;
        pad.buttons[b as number] = { pressed: v as boolean, value: v ? 1 : 0 };
      }, [button, on] as const);
    const axes = (values: number[]): Promise<void> =>
      page.evaluate((v) => {
        (window as unknown as { __pad: { axes: number[] } }).__pad.axes = v;
      }, values);

    // A starts the focused "Einsatz starten" button.
    await press(0, true);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play', null, { timeout: 60_000 });
    await press(0, false);
    expect((await snapshot(page)).gamepad).toEqual({ connected: true, active: true });

    // Left stick forward walks (initial view faces +X).
    const before = await snapshot(page);
    await axes([0, -1, 0, 0]);
    await page.waitForFunction((x) => (window.__KOHORTE__?.snapshot()?.player.x ?? 0) > x + 3, before.player.x, { timeout: 60_000 });
    await axes([0, 0, 0, 0]);

    // Right stick turns the camera: sum the wrapped per-frame yaw changes in the page,
    // because a slow software frame can turn more than half a circle at once.
    await axes([0, 0, 1, 0]);
    const turned = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let last = window.__KOHORTE__!.snapshot()!.cameraYaw;
          let sum = 0;
          let n = 0;
          const tick = (): void => {
            const yaw = window.__KOHORTE__!.snapshot()!.cameraYaw;
            sum += Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last));
            last = yaw;
            if (++n < 8) requestAnimationFrame(tick);
            else resolve(sum);
          };
          requestAnimationFrame(tick);
        }),
    );
    await axes([0, 0, 0, 0]);
    expect(turned).toBeGreaterThan(0.1);

    // Right trigger fires.
    await page.evaluate(() => {
      (window as unknown as { __pad: { buttons: Array<{ pressed: boolean; value: number }> } }).__pad.buttons[7] = { pressed: true, value: 0.9 };
    });
    await page.waitForFunction(() => (window.__KOHORTE__?.snapshot()?.player.ammo ?? 30) <= 26, null, { timeout: 60_000 });
    await press(7, false);

    // Start pauses, Start again resumes.
    await press(9, true);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'pause');
    await press(9, false);
    await frames(page, 3);
    await press(9, true);
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play');
    await press(9, false);
    expect(errors).toEqual([]);
  });
});

test.describe('Kohorte Neun II – touch (tablet)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } });

  test('stick moves, dragging aims, fire and grenade buttons work, pause from the toolbar', async ({ page }, testInfo) => {
    const errors = await openGame(page);
    await page.locator('#start-mission').tap();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play');
    const start = await snapshot(page);
    expect(start.touch.mode).toBe(true);
    expect(start.pointerLocked).toBe(false);
    const stick = page.locator('.reality-touch-stick');
    const fire = page.locator('.reality-touch-action.fire');
    const look = page.locator('.reality-touch-look');
    await expect(stick).toBeVisible();
    await expect(fire).toBeVisible();
    await expect(page.locator('#hint')).toBeHidden();
    await shot(page, testInfo, 'touch-hud');

    const ptr = (target: typeof stick, type: string, id: number, x: number, y: number) =>
      target.dispatchEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, bubbles: true });

    // Stick forward: the player walks along the view direction.
    const sb = (await stick.boundingBox())!;
    const [sx, sy] = [sb.x + sb.width / 2, sb.y + sb.height / 2];
    await ptr(stick, 'pointerdown', 1, sx, sy);
    await ptr(stick, 'pointermove', 1, sx, sy - 50);
    await frames(page, 40);
    await ptr(stick, 'pointerup', 1, sx, sy - 50);
    const walked = await snapshot(page);
    const dist = Math.hypot(walked.player.x - start.player.x, walked.player.z - start.player.z);
    expect(dist).toBeGreaterThan(1);
    const heading = Math.atan2(walked.player.x - start.player.x, walked.player.z - start.player.z);
    expect(Math.abs(Math.atan2(Math.sin(heading - start.cameraYaw), Math.cos(heading - start.cameraYaw)))).toBeLessThan(0.3);

    // Drag on free screen space: the view turns right.
    await ptr(look, 'pointerdown', 2, 700, 400);
    for (let k = 1; k <= 5; k++) await ptr(look, 'pointermove', 2, 700 + k * 30, 400);
    await ptr(look, 'pointerup', 2, 850, 400);
    const turned = await snapshot(page);
    const dyaw = Math.atan2(Math.sin(turned.cameraYaw - walked.cameraYaw), Math.cos(turned.cameraYaw - walked.cameraYaw));
    expect(dyaw).toBeGreaterThan(0.1);

    // Hold fire (and slide the thumb to aim at the same time): ammo drops, the view turns.
    const fb = (await fire.boundingBox())!;
    const [fx, fy] = [fb.x + fb.width / 2, fb.y + fb.height / 2];
    await ptr(fire, 'pointerdown', 3, fx, fy);
    for (let k = 1; k <= 4; k++) await ptr(fire, 'pointermove', 3, fx - k * 20, fy);
    await frames(page, 20);
    await ptr(fire, 'pointerup', 3, fx - 80, fy);
    const fired = await snapshot(page);
    expect(fired.player.ammo).toBeLessThan(start.player.ammo);
    expect(Math.atan2(Math.sin(fired.cameraYaw - turned.cameraYaw), Math.cos(fired.cameraYaw - turned.cameraYaw))).toBeLessThan(-0.05);

    const grenade = page.locator('.reality-touch-action.grenade');
    await grenade.dispatchEvent('pointerdown', { pointerId: 4, pointerType: 'touch', bubbles: true });
    await frames(page, 4);
    await grenade.dispatchEvent('pointerup', { pointerId: 4, pointerType: 'touch', bubbles: true });
    await page.waitForFunction((g) => (window.__KOHORTE__?.snapshot()?.player.grenades ?? g) < g, fired.player.grenades);

    await page.locator('.reality-touch-tool', { hasText: 'Pause' }).tap();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'pause');
    await expect(stick).toBeHidden();
    await page.locator('#resume').tap();
    await page.waitForFunction(() => window.__KOHORTE__?.snapshot()?.state === 'play');
    await expect(stick).toBeVisible();
    expect(errors).toEqual([]);
  });
});
