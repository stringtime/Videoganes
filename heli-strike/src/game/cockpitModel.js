// 3D model of the AH-64D pilot station (rear seat). The group's origin is
// the pilot's eye point; -Z looks forward. Returns references to display
// surfaces and to every interactive element (mesh + id) so that
// CockpitInteractionComponent and CockpitDisplayComponent can drive them.
import * as THREE from 'three';

export const MPD_PAGES = ['FLT', 'TSD', 'WPN', 'ENG', 'FUEL', 'SYS'];

function canvasSurface(w, h, pxW, pxH) {
  const canvas = document.createElement('canvas');
  canvas.width = pxW; canvas.height = pxH;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  mat.color.setScalar(2.4); // displays are emissive: compensate scene exposure
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh, w: pxW, h: pxH };
}

export function buildCockpit() {
  const root = new THREE.Group();
  const elements = []; // { id, mesh, kind, anim }
  const M = {
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2e2c, roughness: 0.8, metalness: 0.25 }),
    panel: new THREE.MeshStandardMaterial({ color: 0x1b1d1e, roughness: 0.92, metalness: 0.05 }),
    console: new THREE.MeshStandardMaterial({ color: 0x232627, roughness: 0.9 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x3a4033, roughness: 0.85 }),
    bezel: new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.6, metalness: 0.2 }),
    btn: new THREE.MeshStandardMaterial({ color: 0x3c3f41, roughness: 0.6, emissive: 0x000000 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x8a8d8a, roughness: 0.35, metalness: 0.8 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.55 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb01a14, roughness: 0.5, emissive: 0x200000 }),
    yellowStripe: new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xaac4d0, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.06, depthWrite: false }),
  };
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = root) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.receiveShadow = true; parent.add(m); return m;
  };
  const el = (id, mesh, kind, extra = {}) => { mesh.material = mesh.material.clone(); mesh.userData.elementId = id; elements.push({ id, mesh, kind, ...extra }); return mesh; };

  // ------------------------------------------------ instrument panel
  const panel = new THREE.Group();
  panel.position.set(0, -0.43, -0.8); panel.rotation.x = -0.2;
  root.add(panel);
  add(new THREE.BoxGeometry(0.98, 0.5, 0.04), M.panel, 0, 0, -0.02, 0, 0, 0, panel);
  // glare shield
  const gs = add(new THREE.BoxGeometry(0.98, 0.02, 0.12), M.panel, 0, 0.252, 0.05, 0.05, 0, 0, panel);
  void gs;

  const displays = {};
  // MPDs
  for (const side of ['L', 'R']) {
    const cx = side === 'L' ? -0.255 : 0.255, cy = -0.03;
    add(new THREE.BoxGeometry(0.29, 0.29, 0.03), M.bezel, cx, cy, 0.005, 0, 0, 0, panel);
    const s = canvasSurface(0.21, 0.21, 512, 512);
    s.mesh.position.set(cx, cy, 0.0215); panel.add(s.mesh);
    displays['mpd' + side] = s;
    const bgeo = new THREE.BoxGeometry(0.022, 0.016, 0.012);
    const pos = [-0.0875, -0.0525, -0.0175, 0.0175, 0.0525, 0.0875];
    pos.forEach((o, i) => {
      const b = add(bgeo, M.btn.clone(), cx + o, cy + 0.127, 0.024, 0, 0, 0, panel);
      el(`mpd${side}.T${i + 1}`, b, 'button', { press: 0 });
    });
    [0.08, 0.04, 0, -0.04, -0.08].forEach((o, i) => {
      const bl = add(bgeo, M.btn.clone(), cx - 0.127, cy + o, 0.024, 0, 0, Math.PI / 2, panel);
      el(`mpd${side}.L${i + 1}`, bl, 'button', { press: 0 });
      const br = add(bgeo, M.btn.clone(), cx + 0.127, cy + o, 0.024, 0, 0, Math.PI / 2, panel);
      el(`mpd${side}.R${i + 1}`, br, 'button', { press: 0 });
    });
    // brightness knob
    const knob = add(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 14), M.black, cx + 0.13, cy - 0.13, 0.025, Math.PI / 2, 0, 0, panel);
    el(`mpd${side}.BRT`, knob, 'knob');
  }
  // EUFD (up-front display)
  add(new THREE.BoxGeometry(0.21, 0.095, 0.02), M.bezel, 0, 0.17, 0.0, 0, 0, 0, panel);
  displays.eufd = canvasSurface(0.192, 0.08, 512, 214);
  displays.eufd.mesh.position.set(0, 0.17, 0.0105); panel.add(displays.eufd.mesh);
  // standby instruments
  add(new THREE.BoxGeometry(0.21, 0.085, 0.02), M.bezel, 0, 0.065, 0.0, 0, 0, 0, panel);
  displays.standby = canvasSurface(0.195, 0.072, 512, 189);
  displays.standby.mesh.position.set(0, 0.065, 0.0105); panel.add(displays.standby.mesh);
  // flight-assist annunciator panel with push buttons
  add(new THREE.BoxGeometry(0.21, 0.07, 0.02), M.bezel, 0, -0.025, 0.0, 0, 0, 0, panel);
  displays.assist = canvasSurface(0.198, 0.06, 512, 155);
  displays.assist.mesh.position.set(0, -0.025, 0.0105); panel.add(displays.assist.mesh);
  const afuncs = ['attitude', 'hover', 'altitude', 'heading', 'trim', 'landing', 'level'];
  afuncs.forEach((f, i) => {
    const b = add(new THREE.BoxGeometry(0.024, 0.012, 0.008), M.btn.clone(), -0.084 + i * 0.028, -0.07, 0.012, 0, 0, 0, panel);
    el(`assist.${f}`, b, 'button', { press: 0 });
  });
  // master warning / caution (glare shield edge)
  for (const [id, x, col] of [['masterWarning', -0.2, 0xff2a1a], ['masterCaution', 0.2, 0xffb020]]) {
    const m = add(new THREE.BoxGeometry(0.06, 0.03, 0.02), new THREE.MeshStandardMaterial({ color: 0x302a20, emissive: col, emissiveIntensity: 0.05, roughness: 0.4 }), x, 0.225, 0.02, 0, 0, 0, panel);
    el(id, m, 'button', { color: col, press: 0 });
  }
  // fire handles + discharge
  const fireGroup = new THREE.Group(); fireGroup.position.set(0, 0.224, 0.02); panel.add(fireGroup);
  for (const [id, x] of [['fire.1', -0.095], ['fire.2', 0.095]]) {
    const h = new THREE.Group(); h.position.set(x, 0, 0); fireGroup.add(h);
    add(new THREE.BoxGeometry(0.07, 0.022, 0.02), new THREE.MeshStandardMaterial({ color: 0x9a1510, emissive: 0x000000, roughness: 0.5 }), 0, 0, 0.012, 0, 0, 0, h);
    add(new THREE.BoxGeometry(0.012, 0.012, 0.03), M.metal, 0, 0, -0.006, 0, 0, 0, h);
    el(id, h.children[0], 'pull', { group: h });
  }
  for (const [id, x] of [['disch.pri', -0.03], ['disch.res', 0.03]]) {
    const b = add(new THREE.BoxGeometry(0.03, 0.018, 0.012), M.btn.clone(), x, 0.224, 0.024, 0, 0, 0, panel);
    el(id, b, 'button', { press: 0 });
  }

  // ------------------------------------------------ consoles
  const lc = new THREE.Group(); lc.position.set(-0.47, -0.58, -0.25); lc.rotation.set(-0.1, 0, 0.2); root.add(lc);
  add(new THREE.BoxGeometry(0.26, 0.06, 0.9), M.console, 0, 0, 0, 0, 0, 0, lc);
  const rc = new THREE.Group(); rc.position.set(0.47, -0.58, -0.25); rc.rotation.set(-0.1, 0, -0.2); root.add(rc);
  add(new THREE.BoxGeometry(0.26, 0.06, 0.9), M.console, 0, 0, 0, 0, 0, 0, rc);

  // power levers (left console, forward)
  const levers = [];
  for (const [i, x] of [[0, -0.04], [1, 0.04]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.035, -0.28); lc.add(pivot);
    add(new THREE.BoxGeometry(0.012, 0.09, 0.012), M.metal, 0, 0.045, 0, 0, 0, 0, pivot);
    const knob = add(new THREE.BoxGeometry(0.03, 0.02, 0.022), M.black, 0, 0.095, 0, 0, 0, 0, pivot);
    el(`eng.${i + 1}`, knob, 'lever', { pivot });
    levers.push(pivot);
  }
  add(new THREE.BoxGeometry(0.14, 0.01, 0.1), M.panel, 0, 0.032, -0.28, 0, 0, 0, lc);
  // start-sequence button & panel
  const startBtn = add(new THREE.BoxGeometry(0.04, 0.012, 0.03), M.btn.clone(), 0, 0.036, -0.15, 0, 0, 0, lc);
  el('start', startBtn, 'button', { press: 0 });
  // collective lever (pivot behind, grip forward)
  const collective = new THREE.Group(); collective.position.set(0.08, 0.04, 0.32); lc.add(collective);
  add(new THREE.CylinderGeometry(0.014, 0.016, 0.42, 8), M.metal, 0, 0.0, -0.21, Math.PI / 2, 0, 0, collective);
  const cgrip = add(new THREE.BoxGeometry(0.05, 0.05, 0.12), M.black, 0, 0.02, -0.44, 0, 0, 0, collective);
  el('collective', cgrip, 'info');
  // left console: parking brake handle
  const brake = add(new THREE.BoxGeometry(0.05, 0.025, 0.03), M.yellowStripe, -0.08, 0.04, 0.05, 0, 0, 0, lc);
  el('parkBrake', brake, 'toggle');

  // right console: switch panel
  const toggle = (id, x, z, guarded = false) => {
    const base = add(new THREE.BoxGeometry(0.03, 0.01, 0.03), M.panel, x, 0.035, z, 0, 0, 0, rc);
    void base;
    const pivot = new THREE.Group(); pivot.position.set(x, 0.04, z); rc.add(pivot);
    const bat = add(new THREE.CylinderGeometry(0.004, 0.005, 0.03, 6), M.metal, 0, 0.015, 0, 0, 0, 0, pivot);
    el(id, bat, 'toggle', { pivot });
    if (guarded) add(new THREE.BoxGeometry(0.036, 0.004, 0.04), M.red, x, 0.068, z, 0, 0, 0, rc);
    return pivot;
  };
  toggle('masterArm', -0.06, -0.32, true);
  toggle('cmAuto', 0.0, -0.32);
  toggle('landingLight', -0.06, -0.2);
  toggle('searchLight', 0.0, -0.2);
  toggle('antiCol', 0.06, -0.2);
  const jett = add(new THREE.BoxGeometry(0.035, 0.014, 0.035), M.red.clone(), 0.06, 0.04, -0.32, 0, 0, 0, rc);
  el('jettison', jett, 'button', { press: 0 });
  // radio control panel
  add(new THREE.BoxGeometry(0.2, 0.012, 0.13), M.bezel, 0, 0.034, -0.03, 0, 0, 0, rc);
  displays.radio = canvasSurface(0.16, 0.06, 384, 144);
  displays.radio.mesh.rotation.x = -Math.PI / 2; displays.radio.mesh.position.set(0, 0.041, -0.05); rc.add(displays.radio.mesh);
  const presetKnob = add(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 16), M.black, -0.06, 0.048, 0.015, 0, 0, 0, rc);
  el('radio.preset', presetKnob, 'knob');
  const xmit = add(new THREE.BoxGeometry(0.03, 0.012, 0.022), M.btn.clone(), 0.05, 0.044, 0.015, 0, 0, 0, rc);
  el('radio.menu', xmit, 'button', { press: 0 });

  // ------------------------------------------------ cyclic & pedals
  const cyclic = new THREE.Group(); cyclic.position.set(0, -0.98, -0.34); root.add(cyclic);
  add(new THREE.CylinderGeometry(0.014, 0.02, 0.5, 8), M.metal, 0, 0.25, 0, 0, 0, 0, cyclic);
  const grip = add(new THREE.BoxGeometry(0.045, 0.12, 0.05), M.black, 0, 0.53, 0, 0, 0, 0, cyclic);
  el('cyclic', grip, 'info');
  add(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 12), M.black, 0, 0.02, 0, 0, 0, 0, cyclic);
  const pedals = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(s * 0.17, -1.0, -0.98); root.add(p);
    add(new THREE.BoxGeometry(0.1, 0.16, 0.02), M.black, 0, 0.06, 0, -0.5, 0, 0, p);
    pedals.push(p);
  }

  // ------------------------------------------------ canopy & structure
  // floor & side walls
  add(new THREE.BoxGeometry(1.3, 0.04, 1.6), M.olive, 0, -1.08, -0.4);
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.04, 0.5, 1.6), M.olive, s * 0.63, -0.75, -0.35);
    // canopy sill
    add(new THREE.BoxGeometry(0.06, 0.05, 1.7), M.frame, s * 0.6, -0.42, -0.35);
  }
  // canopy frame bars (flat-plate canopy)
  const bar = (a, b, t = 0.035) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const m = add(new THREE.BoxGeometry(t, va.distanceTo(vb), t), M.frame, 0, 0, 0);
    m.position.copy(va).lerp(vb, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    return m;
  };
  const fl = [-0.5, -0.1, -1.05], fr = [0.5, -0.1, -1.05];   // windscreen bottom corners
  const tl = [-0.42, 0.45, -0.75], tr = [0.42, 0.45, -0.75]; // windscreen top
  const bl = [-0.48, 0.5, 0.25], br = [0.48, 0.5, 0.25];     // canopy rear top
  bar(fl, tl); bar(fr, tr); bar(tl, tr); bar(tl, bl); bar(tr, br); bar(bl, br);
  bar([-0.6, -0.42, -1.05], fl); bar([0.6, -0.42, -1.05], fr);
  bar([-0.6, -0.42, 0.25], bl); bar([0.6, -0.42, 0.25], br);
  bar([-0.6, -0.42, -0.4], [-0.45, 0.48, -0.25]); bar([0.6, -0.42, -0.4], [0.45, 0.48, -0.25]);
  // blast shield between crew stations (front seat visible below)
  add(new THREE.BoxGeometry(1.1, 0.06, 0.06), M.frame, 0, -0.42, -1.1);
  // front seat (gunner) silhouette below/ahead
  add(new THREE.BoxGeometry(0.7, 0.5, 0.4), M.olive, 0, -0.95, -1.6);
  add(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0x353a30, roughness: 0.7 }), 0, -0.56, -1.75);
  // glass panes (subtle reflections)
  const pane = (pts) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, M.glass); m.renderOrder = 10; root.add(m); return m;
  };
  pane([fl, fr, tr, tl]);
  pane([tl, tr, br, bl]);

  return { root, displays, elements, levers, collective, cyclic, pedals, panel, materials: M };
}
