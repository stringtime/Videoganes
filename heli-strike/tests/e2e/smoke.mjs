// End-to-end browser test (Playwright + headless Chromium).
// Starts a static server, loads the game and drives it through the real DOM
// input paths: keyboard, mouse (cockpit clicks), emulated Xbox / PlayStation
// gamepads, settings UI with rebinding, weapons and mission progress.
// Run: node tests/e2e/smoke.mjs   (screenshots -> tests/e2e/out/)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'tests/e2e/out');
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const url = `http://localhost:${server.address().port}/?q=low`;

let failures = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); if (!ok) failures++; };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
// emulated gamepad (W3C standard mapping), controllable from the test
await page.addInitScript(() => {
  window.__pad = null;
  navigator.getGamepads = () => [window.__pad];
});
const setPad = (id, axes = [0, 0, 0, 0], pressed = []) => page.evaluate(([id, axes, pressed]) => {
  window.__pad = { id, connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) };
}, [id, axes, pressed]);
const G = (fn, arg) => page.evaluate(fn, arg);
const advance = (s) => G((s) => window.__hs.advance(s), s);
const state = () => G(() => { const g = window.__hs, o = g.sim.phys.out; return { paused: g.paused, agl: o.agl, ias: o.ias * 3.6, vs: o.vs, hdg: o.heading, wow: o.weightOnWheels, tq: o.torque, coll: g.sim.lastControls?.collective, obj: g.mission.activeObjective?.id, level: g.sim.assist.level }; });

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__hs && !document.getElementById('menu').hidden, null, { timeout: 30000 });
  check('main menu visible', true);
  await page.screenshot({ path: path.join(outDir, '01-menu.png') });

  // settings: assist function toggle + key rebinding
  await page.click('#btnSettings');
  await page.click('[data-toggle="hover"]');
  check('settings: assist function toggled (custom)', await G(() => window.__hs.sim.assist.custom && !window.__hs.sim.assist.cfg.hover.enabled));
  await page.click('[data-level="1"]');
  check('settings: level 1 restores preset', await G(() => !window.__hs.sim.assist.custom && window.__hs.sim.assist.cfg.hover.enabled));
  await page.click('[data-tab="controls"]');
  await page.click('[data-bind="button.flare.1"]');
  await page.waitForTimeout(100);
  await page.keyboard.press('KeyG');
  check('controls: alternative binding captured', await G(() => JSON.stringify(window.__hs.input.bindings.buttons.flare[1]) === JSON.stringify({ type: 'key', code: 'KeyG' })));
  await page.click('[data-tab="hud"]');
  await page.screenshot({ path: path.join(outDir, '02-settings-hud.png') });
  await page.click('#btnCloseSettings');

  // start mission, level 1
  await page.selectOption('#optAssist', '1');
  await page.click('#btnStart');
  await page.waitForTimeout(800);
  check('mission started in cockpit view', await G(() => window.__hs.state === 'play' && window.__hs.camera3.mode === 'cockpit'));

  // radio: takeoff clearance
  await page.keyboard.press('KeyR'); await advance(0.1);
  await page.keyboard.press('Digit1'); await advance(0.1);
  check('radio: takeoff clearance received', await G(() => window.__hs.mission.clearance));

  // keyboard take-off
  await page.keyboard.down('ShiftLeft'); await advance(4); await page.keyboard.up('ShiftLeft'); await advance(3);
  let s = await state();
  check('keyboard: take-off', !s.wow && s.agl > 8, `agl ${s.agl.toFixed(1)}`);
  await page.keyboard.down('KeyW'); await advance(12); await page.keyboard.up('KeyW');
  s = await state();
  check('keyboard: forward flight', s.ias > 60, `ias ${s.ias.toFixed(0)} km/h`);
  await page.keyboard.down('KeyE'); const h0 = s.hdg; await advance(2); await page.keyboard.up('KeyE');
  s = await state();
  check('keyboard: right pedal turns right', ((s.hdg - h0 + 540) % 360) - 180 > 10, `Δhdg ${(((s.hdg - h0 + 540) % 360) - 180).toFixed(1)}`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '03-cockpit-flight.png') });

  // assist level key
  await page.keyboard.press('KeyL'); await advance(0.1);
  check('assist level cycles with L', (await state()).level === 2);
  await page.keyboard.press('KeyL'); await page.keyboard.press('KeyL'); await page.keyboard.press('KeyL'); await advance(0.1);

  // cockpit interaction mode: click MPD page button and assist button
  await page.keyboard.press('KeyB'); await advance(0.3); await page.waitForTimeout(600); // centre the view
  await page.keyboard.press('Tab'); await page.waitForTimeout(200);
  const elPos = (id) => G((id) => { const g = window.__hs; const v = g.interact.byId[id].mesh.getWorldPosition(g.camera.position.clone()); v.project(g.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; }, id);
  const clickEl = async (id) => { const [x, y] = await elPos(id); await page.mouse.move(x, y); await page.waitForTimeout(250); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(250); };
  await clickEl('mpdL.T3');
  check('cockpit click: left MPD -> WPN page', await G(() => window.__hs.display.page.L === 'WPN'));
  await clickEl('assist.altitude');
  check('cockpit click: altitude assist toggled', await G(() => !window.__hs.sim.assist.cfg.altitude.enabled));
  await clickEl('assist.altitude');
  await clickEl('masterWarning');
  await page.screenshot({ path: path.join(outDir, '04-cockpit-interaction.png') });
  await page.keyboard.press('Tab'); await page.waitForTimeout(100);

  // displays update from state: torque text on ENG page reflects a failed engine
  await G(() => { window.__hs.sim.damage.h.fuelSystem = 0.5; window.__hs.sim.damage.h.hydUtility = 0.3; });
  await advance(1); await page.waitForTimeout(400);
  const warn = await G(() => window.__hs.lastModel?.damage.warnings.map((w) => w.text) || []);
  check('warnings: damage shown on displays', warn.includes('FUEL LEAK') && warn.includes('HYD UTIL PRESS'), warn.join(','));
  check('master caution lit', await G(() => window.__hs.lastModel.damage.masterCaution));
  await G(() => { window.__hs.sim.damage.repairAll(); });

  // external camera available any time
  await page.keyboard.press('KeyV'); await page.waitForTimeout(400);
  check('external camera', await G(() => window.__hs.camera3.mode === 'chase'));
  await page.screenshot({ path: path.join(outDir, '05-external.png') });
  await page.keyboard.press('KeyV'); await page.keyboard.press('KeyV'); await page.waitForTimeout(100);

  // Xbox controller
  await setPad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)', [0, -1, 0, 0]);
  await advance(2);
  const vsPad = (await state()).vs;
  check('xbox pad: left stick up climbs', vsPad > 2, `vs ${vsPad.toFixed(1)} ${JSON.stringify(await state())}`);
  check('xbox pad detected', await G(() => window.__hs.input.padType === 'xbox' && window.__hs.input.lastDevice === 'pad'));
  await setPad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)', [0, 0, 0, 0]); await advance(1);
  // PlayStation controller: Y button (triangle, index 3) toggles view
  await setPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', [0, 0, 0, 0], [3]); await advance(0.1);
  await setPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', [0, 0, 0, 0], []); await advance(0.1);
  check('playstation pad: △ toggles camera', await G(() => window.__hs.input.padType === 'playstation' && window.__hs.camera3.mode === 'chase'));
  await setPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', [0, 0, 0, 0], [3]); await advance(0.1);
  await setPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', [0, 0, 0, 0], []); await advance(0.1);
  await setPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)', [0, 0, 0, 0], [3]); await advance(0.1);
  await G(() => { window.__pad = null; });
  await advance(0.2);

  // weapons: arm, select Hellfire, lock and destroy a pass AAA site from stand-off
  const placed = await G(() => {
    const g = window.__hs; const u = g.units.find((x) => x.type === 'zu23');
    const p = g.sim.phys; const tgt = u.center(g.playerPos.clone());
    let pos = null;
    for (let a = 0; a < 36 && !pos; a++) for (const r of [1800, 2400, 1400]) {
      const x = u.pos.x + Math.cos(a * 0.1745) * r, z = u.pos.z + Math.sin(a * 0.1745) * r;
      const y = Math.max(g.terrain.height(x, z) + 60, u.pos.y + 300);
      if (g.terrain.lineOfSight({ x, y, z }, tgt, 2)) { pos = { x, y, z }; break; }
    }
    if (!pos) return false;
    p.pos.x = pos.x; p.pos.y = pos.y; p.pos.z = pos.z; p.vel.x = p.vel.y = p.vel.z = 0;
    g.sim.assist.hold.alt = null; g.sim.assist.hold.posX = null;
    g.sim.sys.masterArm = true; g.weapons.select('msl'); g.camera3.mode = 'cockpit';
    const dx = tgt.x - pos.x, dz = tgt.z - pos.z;
    const yaw = Math.atan2(-dx, -dz);
    p.q.x = 0; p.q.y = Math.sin(yaw / 2); p.q.z = 0; p.q.w = Math.cos(yaw / 2); p.omega.x = p.omega.y = p.omega.z = 0;
    g.syncModel();
    const local = g.sim.toLocal(tgt); const len = Math.hypot(local.x, local.y, local.z);
    g.camera3.head.yaw = g.camera3.head.tyaw = Math.atan2(-local.x, -local.z);
    g.camera3.head.pitch = g.camera3.head.tpitch = Math.asin(local.y / len);
    g.weapons.toggleLock();
    return true;
  });
  check('weapons: firing position with line of sight found', placed);
  check('weapons: target locked', await G(() => !!window.__hs.weapons.lock), await G(() => window.__hs.weapons.lock?.name || 'none'));
  const before = await G(() => window.__hs.weapons.count('missiles'));
  await page.mouse.move(640, 360);
  await G(() => { window.__hs.input.raw.mouse.add(0); });
  await advance(0.1);
  await G(() => { window.__hs.input.raw.mouse.delete(0); });
  check('weapons: Hellfire launched', (await G(() => window.__hs.weapons.count('missiles'))) === before - 1);
  await advance(12);
  check('weapons: Hellfire destroyed the target', await G(() => window.__hs.units.filter((u) => u.type === 'zu23' && !u.alive).length >= 1));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '06-weapons.png') });

  // mission: clear the pass -> convoy starts moving
  await G(() => { const g = window.__hs; g.mission.objectives.find((o) => o.id === 'takeoff').done = true; g.mission.objectives.find((o) => o.id === 'wp1').done = true; for (const u of g.units) if (u.group === 'pass') u.damage(1e6, g); });
  await advance(0.5);
  check('mission: pass objective complete, convoy moving', await G(() => window.__hs.mission.objectives.find((o) => o.id === 'pass').done && window.__hs.mission.convoy.some((u) => u.speed > 0)));
  // HUD toggle
  await page.keyboard.press('KeyH'); await advance(0.05);
  check('HUD toggles', await G(() => window.__hs.hudSettings.enabled === false));
  await page.keyboard.press('KeyH'); await advance(0.05);
  // pause menu
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('pause menu', await page.isVisible('#pause'));
  await page.click('#btnResume');
} catch (e) {
  check('exception', false, e.message);
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
server.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
