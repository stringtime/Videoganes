import { expect, test, type Page } from '@playwright/test';
import { GAME_SERVER_PORT } from '../../playwright.config.js';

// Offline runs of the cdn build variant: serve the Babylon UMD build from a local file.
const babylonUmdFile = process.env.BABYLON_UMD_FILE;
if (babylonUmdFile) {
  test.beforeEach(async ({ context }) => {
    await context.route('https://cdn.jsdelivr.net/npm/babylonjs@*/babylon.js', (route) =>
      route.fulfill({
        path: babylonUmdFile,
        contentType: 'application/javascript',
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
  });
}

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__REALITY__']>['snapshot']>>;
type Net = NonNullable<Snapshot['net']>;

const SERVER = `ws://localhost:${GAME_SERVER_PORT}`;

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const s = window.__REALITY__?.snapshot();
    if (!s) throw new Error('debug snapshot unavailable');
    return s;
  });
const net = async (page: Page): Promise<Net> => {
  const n = (await snapshot(page)).net;
  if (!n) throw new Error('not in multiplayer');
  return n;
};

/** Open the client (at `url`) and wait for the first frame. Collects errors. */
async function open(page: Page, url: string, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__REALITY__?.ready === true || window.__REALITY__?.error, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__REALITY__?.error ?? null), 'engine reported a fatal error').toBeNull();
}

/** Wait until the server has applied every command `page` recorded so far (ack = seq − pending). */
async function allAcknowledged(page: Page): Promise<void> {
  const { seq } = await net(page);
  await expect.poll(async () => {
    const n = await net(page);
    return n.seq - n.pending;
  }, { timeout: 10_000 }).toBeGreaterThanOrEqual(seq);
}

/** Hold keys for a number of simulation ticks of `page`. */
async function holdKeyForTicks(page: Page, keys: string[], ticks: number): Promise<void> {
  const start = (await snapshot(page)).tick;
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForFunction((t) => (window.__REALITY__?.snapshot()?.tick ?? 0) >= t, start + ticks, { timeout: 60_000 });
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

test.describe('Multiplayer – two players in one world', () => {
  test.describe.configure({ timeout: 240_000 });

  test('both see each other, movement is predicted and replicated, world state is shared, a reload reconnects', async ({ context }, testInfo) => {
    const errors: string[] = [];
    const a = await context.newPage();
    const b = await context.newPage();
    // A world of their own: characters of earlier runs (seats held for a reconnect) stay elsewhere.
    const room = `e2e-${Date.now().toString(36)}`;
    await open(a, `/?server=${SERVER}&room=${room}&renderer=webgl2&quality=low&look=5`, errors);
    await open(b, `/?server=${SERVER}&room=${room}&renderer=webgl2&quality=low&look=11`, errors);

    // Same room, same world.
    const idA = (await net(a)).sessionId;
    const idB = (await net(b)).sessionId;
    expect(idA).not.toBe(idB);
    await expect.poll(async () => (await net(a)).remote.find((r) => r.id === idB)?.look, { timeout: 20_000 }).toBe(11);
    await expect.poll(async () => (await net(b)).remote.find((r) => r.id === idA)?.look, { timeout: 20_000 }).toBe(5);
    const [sa, sb] = [await snapshot(a), await snapshot(b)];
    expect(sa.net!.status).toBe('online');
    expect(sa.seed).toBe('reality-test-world');
    expect(sb.seed).toBe(sa.seed);
    expect(sa.character.look).toBe(5);
    expect(sa.net!.players).toBe(1);
    expect(sb.net!.players).toBe(1);

    // B walks forward 1.5 s: predicted at once on B, replicated to A.
    await b.bringToFront();
    await b.locator('#render-canvas').focus();
    const before = (await snapshot(b)).player;
    await holdKeyForTicks(b, ['KeyW'], 90);
    const walked = (await snapshot(b)).player;
    expect(Math.hypot(walked.x - before.x, walked.z - before.z)).toBeGreaterThan(4);
    // Everything acknowledged; the prediction never had to be corrected (no one pushed B).
    await allAcknowledged(b);
    const nb = await net(b);
    expect(nb.maxCorrection).toBeLessThan(0.001);
    expect(nb.rtt).not.toBeNull();
    // A draws B where B is (interpolated, ~100 ms behind: B stands still now).
    await expect
      .poll(async () => {
        const remote = (await net(a)).remote.find((r) => r.id === nb.sessionId);
        const p = (await snapshot(b)).player;
        return remote ? Math.hypot(remote.x - p.x, remote.y - p.y, remote.z - p.z) : Infinity;
      }, { timeout: 15_000 })
      .toBeLessThan(0.05);

    // Villagers and clock come from the server: both clients agree.
    const [na, nb2] = [(await snapshot(a)).npcs, (await snapshot(b)).npcs];
    expect(na).toHaveLength(5);
    for (let i = 0; i < 5; i++) {
      expect(na[i]!.id).toBe(nb2[i]!.id);
      expect(na[i]!.place).toBe(nb2[i]!.place);
      if (na[i]!.visible && nb2[i]!.visible) expect(Math.hypot(na[i]!.x - nb2[i]!.x, na[i]!.z - nb2[i]!.z)).toBeLessThan(1);
    }
    expect(Math.abs((await snapshot(a)).time.hours - (await snapshot(b)).time.hours)).toBeLessThan(0.02);

    // T on A asks the server to fast-forward: B's clock follows. K on A: B sees A's new look.
    await a.bringToFront();
    await a.locator('#render-canvas').focus();
    await a.keyboard.press('KeyT');
    await a.keyboard.press('KeyK');
    await expect.poll(async () => (await snapshot(b)).time.scale, { timeout: 10_000 }).toBe(30);
    await expect.poll(async () => (await net(b)).remote.find((r) => r.id === idA)?.look, { timeout: 10_000 }).toBe(6);
    expect((await snapshot(a)).character.look).toBe(6);
    await a.keyboard.press('KeyT');
    await a.keyboard.press('KeyT'); // 300 → back to 1
    await expect.poll(async () => (await snapshot(b)).time.scale, { timeout: 10_000 }).toBe(1);

    // Reload B: it gets its character back (same session, same place); A sees no extra player.
    const placeB = (await snapshot(b)).player;
    await b.reload();
    await b.waitForFunction(() => window.__REALITY__?.ready === true || window.__REALITY__?.error, null, { timeout: 60_000 });
    const nb3 = await net(b);
    expect(nb3.resumed).toBe(true);
    expect(nb3.sessionId).toBe(idB);
    const after = (await snapshot(b)).player;
    expect(Math.hypot(after.x - placeB.x, after.z - placeB.z)).toBeLessThan(0.05);
    await expect.poll(async () => (await net(b)).remote.some((r) => r.id === idA), { timeout: 10_000 }).toBe(true);
    expect((await net(a)).players).toBe(1);
    expect((await net(b)).players).toBe(1);
    expect((await net(a)).remote.filter((r) => r.id === idB)).toHaveLength(1);

    // After the reload B still moves, and A sees it.
    await b.bringToFront();
    await b.locator('#render-canvas').focus();
    await holdKeyForTicks(b, ['KeyS'], 30);
    await allAcknowledged(b);
    const back = (await snapshot(b)).player;
    expect(Math.hypot(back.x - after.x, back.z - after.z)).toBeGreaterThan(1);
    await expect
      .poll(async () => {
        const remote = (await net(a)).remote.find((r) => r.id === idB);
        return remote ? Math.hypot(remote.x - back.x, remote.z - back.z) : Infinity;
      }, { timeout: 15_000 })
      .toBeLessThan(0.05);

    await a.screenshot({ path: testInfo.outputPath('player-a.png') });
    await b.screenshot({ path: testInfo.outputPath('player-b.png') });
    expect(errors).toEqual([]);
    await a.close();
    await b.close();
  });

  test('the game server serves the client: ?server=auto connects to the page origin', async ({ page }) => {
    test.skip(process.env.E2E_TARGET === 'dev', 'the dev server does not build the client for the game server');
    const errors: string[] = [];
    await open(page, `http://localhost:${GAME_SERVER_PORT}/?server=auto&renderer=webgl2&quality=low`, errors);
    const n = await net(page);
    expect(n.status).toBe('online');
    expect(n.sessionId.length).toBeGreaterThan(4);
    expect(errors).toEqual([]);
  });

  test('an unreachable server is reported, not ignored', async ({ page }) => {
    await page.goto('/?server=ws://localhost:9&renderer=webgl2&quality=low');
    await page.waitForFunction(() => window.__REALITY__?.error, null, { timeout: 30_000 });
    expect(await page.evaluate(() => window.__REALITY__?.error)).toContain('Spielserver');
    await expect(page.locator('#fatal')).toBeVisible();
  });
});
