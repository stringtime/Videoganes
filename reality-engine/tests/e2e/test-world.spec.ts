import { expect, test, type Page } from '@playwright/test';

// Offline runs of the cdn build variant: serve the Babylon UMD build from a local file.
// The page's Subresource Integrity check still verifies the exact bytes.
const babylonUmdFile = process.env.BABYLON_UMD_FILE;
if (babylonUmdFile) {
  test.beforeEach(async ({ page }) => {
    await page.route('https://cdn.jsdelivr.net/npm/babylonjs@*/babylon.js', (route) =>
      route.fulfill({
        path: babylonUmdFile,
        contentType: 'application/javascript',
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
  });
}

type Snapshot = {
  backend: string;
  adapter: string;
  tier: string | null;
  frames: number;
  tick: number;
  fps: number;
  entities: number;
  player: { x: number; y: number; z: number; yaw: number; grounded: boolean };
  cameraYaw: number;
  environmentLighting: string;
  groundHeight: number;
  trees: number;
  treeTiles: number;
  treeShadowTiles: number;
  frontToBack: boolean;
  gpuTimer: boolean;
  houses: number;
  cameraDistance: number;
  boulders: number;
  time: { hours: number; scale: number; sunElevation: number; light: 'sun' | 'moon'; lightIntensity: number; environmentRebuilds: number; skyRadius: number; farPlane: number; cameraBeta: number };
  biome: string;
  npcs: { id: string; name: string; role: string; state: 'inside' | 'walking' | 'idle'; activity: string; place: string; visible: boolean; x: number; y: number; z: number }[];
  character: { look: number; height: number; state: 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land'; weights: Record<string, number>; phase: number; vertices: number; bones: number };
  textures: { photoMaterials: number; normalMaps: number; armMaps: number; loading: number };
  groundCover: { enabled: boolean; patches: number; drawn: number };
  terrain: { chunks: number; levels: number[]; vertices: number; levelUnderPlayer: number };
};

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const s = window.__REALITY__?.snapshot();
    if (!s) throw new Error('debug snapshot unavailable');
    return s;
  });

/** Open the client and wait until the first frame was rendered. Collects console errors. */
async function openWorld(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.__REALITY__?.ready === true || window.__REALITY__?.error, null, {
    timeout: 60_000,
  });
  const fatal = await page.evaluate(() => window.__REALITY__?.error ?? null);
  expect(fatal, 'engine reported a fatal error').toBeNull();
  await expect(page.locator('#loading')).toBeHidden();
  return errors;
}

/** Hold a key for a number of simulation ticks (robust against slow software rendering). */
async function holdKeyForTicks(page: Page, keys: string[], ticks: number): Promise<void> {
  const start = (await snapshot(page)).tick;
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForFunction((t) => (window.__REALITY__?.snapshot()?.tick ?? 0) >= t, start + ticks, {
    timeout: 60_000,
  });
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

test.describe('Milestone 1 – test world', () => {
  test('boots with WebGL 2, renders frames and shows diagnostics', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=medium');
    const first = await snapshot(page);
    expect(first.backend).toBe('webgl2');
    expect(first.tier).toBe('medium');
    // 1 player + 10 pillars + 2 gate posts + 12 spheres + crates + tree trunks in the playable area
    expect(first.entities).toBeGreaterThan(200);
    expect(first.trees).toBeGreaterThan(300);
    expect(first.houses).toBeGreaterThanOrEqual(8);
    // Biomes: the spawn clearing is meadow; boulders lie mostly in the rocky highland.
    expect(first.biome).toBe('meadow');
    expect(first.boulders).toBeGreaterThan(200);
    // Terrain: 6×6 chunks, full detail near the camera, coarser far away.
    expect(first.terrain.chunks).toBe(36);
    expect(first.terrain.levels.reduce((a, b) => a + b, 0)).toBe(36);
    expect(first.terrain.levels[0]).toBeGreaterThan(0);
    expect(first.terrain.levels[3]).toBeGreaterThan(0);
    expect(first.terrain.levelUnderPlayer).toBe(0);
    expect(first.terrain.vertices).toBeLessThan(241 * 241); // the former single mesh

    await page.waitForFunction((f) => (window.__REALITY__?.snapshot()?.frames ?? 0) > f + 10, first.frames);
    await expect(page.locator('.reality-perf-overlay')).toContainText('WEBGL2');
    // Forest is tiled; only tiles near the camera cast shadows.
    const forest = await snapshot(page);
    expect(forest.treeTiles).toBeGreaterThan(20);
    expect(forest.treeShadowTiles).toBeGreaterThan(0);
    expect(forest.treeShadowTiles).toBeLessThan(forest.treeTiles / 2);
    // Opaque draw order: front-to-back by default, O toggles it (diagnostic A/B).
    expect(forest.frontToBack).toBe(true);
    await page.keyboard.press('KeyO');
    expect((await snapshot(page)).frontToBack).toBe(false);
    await page.keyboard.press('KeyO');
    expect((await snapshot(page)).frontToBack).toBe(true);
    // Sky cube is GGX-prefiltered once before it becomes the environment texture.
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.environmentLighting !== 'pending');
    expect((await snapshot(page)).environmentLighting).toBe('prefiltered');

    const canvas = page.locator('#render-canvas');
    const box = await canvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    await page.screenshot({ path: testInfo.outputPath('boot.png') });
    expect(errors).toEqual([]);
  });

  test('player walks forward, turns, jumps and lands', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    await page.locator('#render-canvas').focus();
    const start = await snapshot(page);
    expect(start.player).toMatchObject({ x: 0, y: 0, z: 0, grounded: true });

    // Camera looks along +Z at start, so W moves the player to +Z.
    await holdKeyForTicks(page, ['KeyW'], 60); // 1 simulated second
    const walked = await snapshot(page);
    expect(walked.player.z).toBeGreaterThan(3);
    expect(Math.abs(walked.player.x)).toBeLessThan(0.05);

    // D strafes right (+X) and turns the character toward +X.
    await holdKeyForTicks(page, ['KeyD'], 60);
    const strafed = await snapshot(page);
    expect(strafed.player.x).toBeGreaterThan(walked.player.x + 2);
    expect(strafed.player.yaw).toBeCloseTo(Math.PI / 2, 1);

    // Jump: leaves the ground, then lands again.
    await page.keyboard.press('Space');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.y ?? 0) > 0.3);
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.player.grounded === true);
    expect((await snapshot(page)).player.y).toBe(0);

    await page.screenshot({ path: testInfo.outputPath('after-movement.png') });
    expect(errors).toEqual([]);
  });

  test('character: skinned figure animates idle → walk → run → jump → idle, K switches the Character DNA', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    await page.locator('#render-canvas').focus();
    const start = await snapshot(page);
    expect(start.character).toMatchObject({ look: 0, state: 'idle', bones: 17 });
    expect(start.character.vertices).toBeGreaterThan(1000);
    expect(start.character.height).toBeGreaterThan(1.5);
    expect(start.character.height).toBeLessThan(2.0);

    // Walking: the walk state takes over and the gait phase advances with distance.
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.character.state === 'walk');
    const phase0 = (await snapshot(page)).character.phase;
    await page.waitForFunction((p) => {
      const c = window.__REALITY__?.snapshot()?.character;
      return c !== undefined && c.phase !== p && c.weights['walk']! > 0.99;
    }, phase0);

    // Running with Shift, then stopping returns to idle.
    await page.keyboard.down('ShiftLeft');
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.character.state === 'run');
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyD');
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.character.state === 'idle');

    // Jump: airborne state while off the ground, idle again after landing.
    await page.keyboard.press('Space');
    await page.waitForFunction(() => {
      const s = window.__REALITY__?.snapshot();
      return s != null && !s.player.grounded && (s.character.state === 'jump' || s.character.state === 'fall');
    });
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.player.grounded === true);
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.character.state === 'idle');

    // K rebuilds the figure from the next DNA seed.
    await page.keyboard.press('KeyK');
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.character.look === 1);
    const next = (await snapshot(page)).character;
    expect(next.bones).toBe(17);
    expect(next.height).not.toBe(start.character.height);
    await expect(page.locator('.reality-perf-overlay')).toContainText('#1 ·');

    await page.screenshot({ path: testInfo.outputPath('character.png') });
    expect(errors).toEqual([]);
  });

  test('terrain: the player runs from the flat plateau into the hills and stays on the ground', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    await page.locator('#render-canvas').focus();
    const start = await snapshot(page);
    expect(start.groundHeight).toBe(0); // spawn plateau is flat

    // Step right into the gap of the pillar ring (x≈4), then run backward (−Z)
    // until well beyond the plateau edge (+Z leads to the flattened village).
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.x ?? 0) > 4);
    await page.keyboard.up('KeyD');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyS');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.z ?? 0) < -50, undefined, { timeout: 120_000 });
    await page.keyboard.up('KeyS');
    await page.keyboard.up('ShiftLeft');
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.player.grounded === true);

    const out = await snapshot(page);
    expect(Math.abs(out.groundHeight)).toBeGreaterThan(0.2); // hills, not the plateau
    expect(out.player.y).toBeCloseTo(out.groundHeight, 3); // feet on the rendered surface
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.terrain.levelUnderPlayer === 0); // streamed to full detail
    await page.screenshot({ path: testInfo.outputPath('terrain-hills.png') });
    expect(errors).toEqual([]);
  });

  test('village: houses push the camera in front of them, it eases back out once clear', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    await page.locator('#render-canvas').focus();
    // Through the pillar-ring gap (x≈4) toward the village, onto its south street
    // (x≈0), and up to z≈50 where houses stand on both sides of the street.
    await page.keyboard.down('KeyD');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.x ?? 0) > 4);
    await page.keyboard.up('KeyD');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.z ?? 0) > 40, undefined, { timeout: 120_000 });
    await page.keyboard.up('KeyW');
    await page.keyboard.down('KeyA');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.x ?? 9) < 1);
    await page.keyboard.up('KeyA');
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.z ?? 0) > 49.5);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');

    const street = await snapshot(page);
    expect(street.houses).toBeGreaterThanOrEqual(8);
    expect(street.cameraDistance).toBeGreaterThan(8); // looking down the street: nothing in the way

    // Orbit a quarter turn: the camera would now be inside a house beside the street.
    await page.mouse.move(400, 400);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) await page.mouse.move(400 + i * 20, 400);
    await page.mouse.up();
    await page.waitForFunction((f) => (window.__REALITY__?.snapshot()?.frames ?? 0) > f + 5, street.frames);
    const side = await snapshot(page);
    expect(Math.abs(side.cameraYaw - street.cameraYaw)).toBeGreaterThan(1);
    expect(side.cameraDistance).toBeLessThan(street.cameraDistance - 2);
    await page.screenshot({ path: testInfo.outputPath('village-camera-side.png') });

    // Orbit back toward the street: the view is clear again and the camera glides out.
    await page.mouse.move(1000, 400);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) await page.mouse.move(1000 - i * 20, 400);
    await page.mouse.up();
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.cameraDistance ?? 0) > 8, undefined, { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('static colliders block the player', async ({ page }) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=0');
    await page.locator('#render-canvas').focus();
    // A pillar of the stone circle stands at (0, 14) with half-size 0.6; player radius is 0.4.
    await holdKeyForTicks(page, ['ShiftLeft', 'KeyW'], 240);
    const s = await snapshot(page);
    expect(s.player.z).toBeGreaterThan(12.5);
    expect(s.player.z).toBeLessThanOrEqual(14 - 0.6 - 0.4 + 1e-6);
    expect(errors).toEqual([]);
  });

  test('ground cover: grass around the camera scales with the tier, G switches it off and on', async ({ page }) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=medium');
    await page.locator('#render-canvas').focus();
    const settle = async (): Promise<Snapshot> => {
      const f = (await snapshot(page)).frames;
      await page.waitForFunction((f0) => (window.__REALITY__?.snapshot()?.frames ?? 0) > f0 + 25, f);
      return snapshot(page);
    };
    const medium = await settle();
    expect(medium.groundCover.enabled).toBe(true);
    expect(medium.groundCover.patches).toBeGreaterThan(8);
    expect(medium.groundCover.drawn).toBeGreaterThan(1500);

    await page.keyboard.press('KeyQ'); // high: wider range, full density
    const high = await settle();
    expect(high.tier).toBe('high');
    expect(high.groundCover.drawn).toBeGreaterThan(medium.groundCover.drawn);

    await page.keyboard.press('KeyQ');
    await page.keyboard.press('KeyQ'); // ultra → low
    const low = await settle();
    expect(low.tier).toBe('low');
    expect(low.groundCover.drawn).toBeGreaterThan(0);
    expect(low.groundCover.drawn).toBeLessThan(medium.groundCover.drawn);

    await page.keyboard.press('KeyG');
    const off = await settle();
    expect(off.groundCover).toEqual({ enabled: false, patches: 0, drawn: 0 });
    await page.keyboard.press('KeyG');
    const on = await settle();
    expect(on.groundCover.enabled).toBe(true);
    expect(on.groundCover.drawn).toBe(low.groundCover.drawn); // rebuilt identically from the seed
    expect(errors).toEqual([]);
  });

  test('day and night: starts at the given time, T fast-forwards, sun and moon take turns', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const errors = await openWorld(page, '?renderer=webgl2&quality=medium&time=21.5');
    await page.locator('#render-canvas').focus();
    const night = await snapshot(page);
    expect(night.time.hours).toBeGreaterThanOrEqual(21.5);
    expect(night.time.hours).toBeLessThan(21.7);
    expect(night.time.light).toBe('moon');
    expect(night.time.sunElevation).toBeLessThan(-5);
    expect(night.time.lightIntensity).toBeLessThan(0.5);
    // Regression: the sky dome must lie inside the camera's far plane, or it is clipped away
    // and only the flat clear color remains.
    expect(night.time.skyRadius).toBeGreaterThan(0.9 * night.time.farPlane);
    expect(night.time.skyRadius).toBeLessThan(night.time.farPlane);
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.environmentLighting === 'prefiltered');
    await page.screenshot({ path: testInfo.outputPath('night.png') });

    // ×30, ×300: the night passes in seconds; the sun rises and takes over.
    await page.keyboard.press('KeyT');
    await page.keyboard.press('KeyT');
    expect((await snapshot(page)).time.scale).toBe(300);
    await page.waitForFunction(
      () => {
        const t = window.__REALITY__?.snapshot()?.time;
        return !!t && t.light === 'sun' && t.lightIntensity > 1.5 && t.hours > 6 && t.hours < 18;
      },
      undefined,
      { timeout: 120_000 },
    );
    const day = await snapshot(page);
    // The dome follows a quality switch (different far plane).
    await page.keyboard.press('KeyQ');
    await page.waitForFunction(() => {
      const t = window.__REALITY__?.snapshot()?.time;
      return !!t && t.farPlane !== undefined && Math.abs(t.skyRadius - 0.98 * t.farPlane) < 1e-6;
    });
    // The environment cube followed the sky (throttled, but more than once).
    expect(day.time.environmentRebuilds).toBeGreaterThan(night.time.environmentRebuilds);
    await page.keyboard.press('KeyT'); // back to ×1
    expect((await snapshot(page)).time.scale).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('day.png') });
    expect(errors).toEqual([]);
  });

  test('villagers: five NPCs follow their daily routine – asleep at night, at work by day, walk home at noon', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    // 2 a.m.: everybody is asleep at home (inside, not drawn).
    let errors = await openWorld(page, '?renderer=webgl2&quality=low&time=2');
    const night = await snapshot(page);
    expect(night.npcs).toHaveLength(5);
    expect(new Set(night.npcs.map((n) => n.name)).size).toBe(5);
    for (const npc of night.npcs) expect(npc).toMatchObject({ state: 'inside', visible: false, activity: 'schläft' });
    expect(errors).toEqual([]);

    // Shortly before noon: all five are out at their places; at 12:00 Greta leaves the market for lunch at home.
    errors = await openWorld(page, '?renderer=webgl2&quality=low&time=11.98');
    const morning = await snapshot(page);
    for (const npc of morning.npcs) {
      expect(npc.visible).toBe(true);
      expect(npc.state).toBe('idle');
      // In the village (center 0/70, radius 30), standing on its leveled ground.
      expect(Math.hypot(npc.x - 0, npc.z - 70)).toBeLessThan(31.5);
      expect(Math.abs(npc.y - morning.npcs[0]!.y)).toBeLessThan(0.5);
    }
    const greta = morning.npcs.find((n) => n.id === 'greta')!;
    expect(greta).toMatchObject({ activity: 'verkauft Brot', place: 'am Markt' });
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.npcs.find((n) => n.id === 'greta')?.state === 'walking', undefined, {
      timeout: 60_000,
    });
    const walking = await snapshot(page);
    expect(walking.npcs.find((n) => n.id === 'greta')).toMatchObject({ activity: 'isst zu Mittag', place: 'zu Hause', visible: true });
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.npcs.find((n) => n.id === 'greta')?.state === 'inside', undefined, {
      timeout: 240_000,
      polling: 500,
    });
    const home = await snapshot(page);
    const gretaHome = home.npcs.find((n) => n.id === 'greta')!;
    expect(gretaHome.visible).toBe(false);
    expect(Math.hypot(gretaHome.x - greta.x, gretaHome.z - greta.z)).toBeGreaterThan(5); // she really walked
    await page.screenshot({ path: testInfo.outputPath('villagers.png') });
    expect(errors).toEqual([]);
  });

  test('the camera can look up at the sky: it dips below the player and closes in instead of entering the ground', async ({ page }) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&time=12');
    const before = await snapshot(page);
    expect(before.time.cameraBeta).toBeLessThan(Math.PI / 2);
    const box = (await page.locator('#render-canvas').boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(x, y - i * 20);
    await page.mouse.up();
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.time.cameraBeta ?? 0) > Math.PI / 2 + 0.1);
    const up = await snapshot(page);
    // Below the target's level the ground limits the distance, not the pitch.
    expect(up.cameraDistance).toBeLessThan(before.cameraDistance - 2);
    expect(errors).toEqual([]);
  });

  test('quality tiers can be switched at runtime', async ({ page }) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low');
    // Photo textures (relative URLs, as on a static host) all load; low draws albedo only.
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.textures.loading === 0, null, { timeout: 60_000 });
    const start = (await snapshot(page)).textures;
    expect(start.photoMaterials).toBeGreaterThanOrEqual(10); // village 4, ground, pillars, gate, crates, boulders, 2 barks
    expect(start).toMatchObject({ normalMaps: 0, armMaps: 0 });
    for (const expected of ['medium', 'high', 'ultra', 'low']) {
      const before = (await snapshot(page)).frames;
      await page.keyboard.press('KeyQ');
      await page.waitForFunction((f) => (window.__REALITY__?.snapshot()?.frames ?? 0) > f + 3, before);
      const s = await snapshot(page);
      expect(s.tier).toBe(expected);
      // low has no shadows, so no tree tile may stay registered as a caster.
      if (expected === 'low') expect(s.treeShadowTiles).toBe(0);
      else expect(s.treeShadowTiles).toBeGreaterThan(0);
      // Texture detail follows the tier: medium drops only the ground's ARM map.
      const n = s.textures.photoMaterials;
      const detail = { low: [0, 0], medium: [n, n - 1], high: [n, n], ultra: [n, n] }[expected]!;
      expect([s.textures.normalMaps, s.textures.armMaps]).toEqual(detail);
    }
    expect(errors).toEqual([]);
  });

  test('high quality: orbit camera with the mouse to the PBR showcase', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=high');
    const before = await snapshot(page);
    await page.screenshot({ path: testInfo.outputPath('high-front.png') });

    // Drag horizontally to orbit the camera around the player.
    await page.mouse.move(640, 400);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(640 + i * 24, 400 + i * 2);
    await page.mouse.up();
    await page.waitForFunction((f) => (window.__REALITY__?.snapshot()?.frames ?? 0) > f + 5, before.frames);

    const after = await snapshot(page);
    expect(Math.abs(after.cameraYaw - before.cameraYaw)).toBeGreaterThan(0.5);
    await page.screenshot({ path: testInfo.outputPath('high-orbit.png') });
    expect(errors).toEqual([]);
  });

  test('auto backend selection falls back gracefully', async ({ page }) => {
    const errors = await openWorld(page, '?renderer=auto&quality=low');
    const s = await snapshot(page);
    expect(['webgpu', 'webgl2']).toContain(s.backend);
    expect(errors).toEqual([]);
  });
});

test.describe('Milestone 1 – touch devices', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('virtual stick moves the player and the jump button jumps', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low');
    const stick = page.locator('.reality-touch-stick');
    await expect(stick).toBeVisible();
    await expect(page.locator('.reality-touch-jump')).toBeVisible();

    // Push the stick fully up (= forward) with a synthetic touch pointer.
    const box = (await stick.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const pointer = (type: string, x: number, y: number) =>
      stick.dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true });
    const start = await snapshot(page);
    await pointer('pointerdown', cx, cy);
    await pointer('pointermove', cx, cy - 80);
    await page.waitForFunction((t) => (window.__REALITY__?.snapshot()?.tick ?? 0) >= t + 60, start.tick);
    await page.screenshot({ path: testInfo.outputPath('touch.png') });
    await pointer('pointerup', cx, cy - 80);
    const moved = await snapshot(page);
    // Full deflection = run speed, so clearly more than walking distance.
    expect(moved.player.z).toBeGreaterThan(5);
    expect(Math.abs(moved.player.x)).toBeLessThan(0.05);

    // Released stick: the player stops.
    await page.waitForFunction((t) => (window.__REALITY__?.snapshot()?.tick ?? 0) >= t + 30, moved.tick);
    const stopped = await snapshot(page);
    await page.waitForFunction((t) => (window.__REALITY__?.snapshot()?.tick ?? 0) >= t + 30, stopped.tick);
    expect((await snapshot(page)).player.z).toBeCloseTo(stopped.player.z, 5);

    await page.locator('.reality-touch-jump').dispatchEvent('pointerdown', { pointerId: 8, pointerType: 'touch', bubbles: true });
    await page.waitForFunction(() => (window.__REALITY__?.snapshot()?.player.y ?? 0) > 0.3);
    await page.locator('.reality-touch-jump').dispatchEvent('pointerup', { pointerId: 8, pointerType: 'touch', bubbles: true });
    await page.waitForFunction(() => window.__REALITY__?.snapshot()?.player.grounded === true);
    expect(errors).toEqual([]);
  });

  test('toolbar replaces the Q / O / F3 keys', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    const quality = page.locator('.reality-touch-tool', { hasText: 'Qualität' });
    await expect(quality).toHaveText('Qualität: low');
    await quality.tap();
    await expect(quality).toHaveText('Qualität: medium');
    expect((await snapshot(page)).tier).toBe('medium');

    const order = page.locator('.reality-touch-tool', { hasText: 'Reihenfolge' });
    await order.tap();
    await expect(order).toHaveText('Reihenfolge: Material');
    expect((await snapshot(page)).frontToBack).toBe(false);

    const overlay = page.locator('.reality-perf-overlay');
    await expect(overlay).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('touch-toolbar.png') });
    await page.locator('.reality-touch-tool', { hasText: 'Diagnose' }).tap();
    await expect(overlay).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Milestone 1 – touch portrait', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('toolbar, title and overlay do not overlap', async ({ page }, testInfo) => {
    const errors = await openWorld(page, '?renderer=webgl2&quality=low&stats=1');
    const brand = (await page.locator('.brand').boundingBox())!;
    const tools = (await page.locator('.reality-touch-tools').boundingBox())!;
    const overlay = (await page.locator('.reality-perf-overlay').boundingBox())!;
    await page.screenshot({ path: testInfo.outputPath('portrait.png') });
    expect(tools.y).toBeGreaterThanOrEqual(brand.y + brand.height);
    expect(overlay.y).toBeGreaterThanOrEqual(tools.y + tools.height);
    expect(tools.x + tools.width).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
  });
});

test('touch controls stay hidden on desktop', async ({ page }) => {
  await openWorld(page, '?renderer=webgl2&quality=low&stats=0');
  await expect(page.locator('.reality-touch')).toBeHidden();
});
