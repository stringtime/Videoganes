// Procedural external AH-64D model (body frame: -Z forward, +Y up).
import * as THREE from 'three';

export function makeApacheModel() {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0x3b4233, roughness: 0.78, metalness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d201b, roughness: 0.7, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x23323a, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.55 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x575b57, roughness: 0.45, metalness: 0.7 });
  const exterior = []; // meshes hidden in cockpit view (they would enclose the eye point)
  let ext = true;
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); if (ext) exterior.push(m); return m;
  };

  // fuselage: tapered box via lathe-like extrusion
  const body = new THREE.BoxGeometry(1.25, 1.55, 6.2, 1, 1, 6);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = (z + 3.1) / 6.2; // 0 nose .. 1 rear
    const nose = Math.max(0, 1 - t * 3);
    pos.setX(i, pos.getX(i) * (1 - nose * 0.45));
    if (pos.getY(i) > 0) pos.setY(i, pos.getY(i) * (1 - nose * 0.35));
  }
  body.computeVertexNormals();
  add(body, paint, 0, 0, -0.6);
  // tandem canopy (flat-plate)
  add(new THREE.BoxGeometry(1.0, 0.75, 1.5), glass, 0, 0.95, -2.55, 0.12);
  add(new THREE.BoxGeometry(1.05, 0.85, 1.6), glass, 0, 1.18, -1.05, 0.05);
  // canopy frames
  for (const z of [-3.25, -1.85, -0.3]) add(new THREE.BoxGeometry(1.1, 0.08, 0.08), dark, 0, z < -3 ? 0.85 : 1.55, z);
  // tail boom
  const boom = add(new THREE.CylinderGeometry(0.28, 0.5, 6.5, 10), paint, 0, 0.55, 5.6, Math.PI / 2);
  boom.scale.set(1, 1, 1.25);
  // vertical fin + tail rotor mount
  add(new THREE.BoxGeometry(0.16, 2.1, 1.3), paint, 0, 1.5, 9.4, -0.35);
  // horizontal stabilator
  add(new THREE.BoxGeometry(3.3, 0.07, 0.8), paint, 0, 0.35, 9.3);
  // engine nacelles (visible from the cockpit)
  ext = false;
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.42, 0.42, 2.4, 12), paint, s * 0.95, 0.8, 0.2, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.32, 0.38, 0.4, 10), dark, s * 0.95, 0.8, 1.55, Math.PI / 2);
    // stub wing
    add(new THREE.BoxGeometry(2.4, 0.12, 1.1), paint, s * 1.85, -0.05, -0.3, 0, 0, s * -0.06);
  }
  ext = true;
  // mast & hub
  add(new THREE.CylinderGeometry(0.18, 0.25, 1.0, 10), metal, 0, 1.7, 0);
  add(new THREE.SphereGeometry(0.36, 12, 8), dark, 0, 2.15, 0);
  // fuselage hump
  add(new THREE.BoxGeometry(1.0, 0.55, 2.6), paint, 0, 1.0, 0.4);
  // TADS/PNVS nose turret
  const tads = add(new THREE.SphereGeometry(0.42, 14, 10), dark, 0, -0.35, -3.9);
  add(new THREE.BoxGeometry(0.55, 0.38, 0.3), glass, 0, -0.35, -4.25);
  // gun
  const gun = new THREE.Group(); gun.position.set(0, -1.05, -2.6); g.add(gun);
  add(new THREE.BoxGeometry(0.35, 0.3, 0.5), dark, 0, 0, 0, 0, 0, 0, gun);
  const barrel = add(new THREE.CylinderGeometry(0.055, 0.06, 1.7, 8), metal, 0, -0.05, -0.95, Math.PI / 2, 0, 0, gun);
  void barrel;
  // gear
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), metal, s * 1.0, -1.25, -1.6, 0, 0, s * 0.25);
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 14), dark, s * 1.05, -1.6, -1.6, 0, 0, Math.PI / 2);
  }
  add(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 10), dark, 0, -1.5, 9.3, 0, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), metal, 0, -1.05, 9.3);

  // store pylons (meshes per station, updated by setStores)
  const storeMeshes = [];
  const storeGeo = {
    m261: new THREE.CylinderGeometry(0.29, 0.29, 1.7, 12),
    m299: new THREE.BoxGeometry(0.5, 0.45, 1.65),
    tank: new THREE.CapsuleGeometry(0.38, 1.9, 6, 12),
  };
  const storeMat = { m261: dark, m299: new THREE.MeshStandardMaterial({ color: 0x4a4f3c, roughness: 0.8 }), tank: paint };

  // main rotor
  const rotor = new THREE.Group(); rotor.position.set(0, 2.2, 0); g.add(rotor);
  const bladeGeo = new THREE.BoxGeometry(7.0, 0.05, 0.53); bladeGeo.translate(3.6, 0, 0);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(bladeGeo, dark); b.rotation.y = i * Math.PI / 2; b.castShadow = true; rotor.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(7.3, 48), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 2.2; g.add(disc);
  // tail rotor (scissor, 4 blades) on the left of the fin
  const tail = new THREE.Group(); tail.position.set(-0.25, 2.15, 9.6); g.add(tail);
  const tb = new THREE.BoxGeometry(0.04, 2.8, 0.22);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(tb, dark); b.rotation.x = i * Math.PI / 2 + (i % 2 ? 0.55 : 0); tail.add(b); }
  const tailDisc = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), disc.material);
  tailDisc.rotation.y = Math.PI / 2; tailDisc.position.copy(tail.position); g.add(tailDisc);

  // lights
  const antiCol = add(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }), 0, 1.3, 1.5);
  const landLight = new THREE.SpotLight(0xfff2d0, 0, 260, 0.45, 0.5, 1.3);
  landLight.position.set(0, -0.9, -2.8); landLight.target.position.set(0, -10, -14);
  g.add(landLight, landLight.target);

  return {
    group: g, rotor, tail, disc, tailDisc, gun, tads, antiCol, landLight, exterior,
    setCockpitView(on) { for (const m of exterior) m.visible = !on; },
    setStores(stations) {
      for (const m of storeMeshes) g.remove(m);
      storeMeshes.length = 0;
      for (const s of stations) {
        if (s.store === 'empty' || s.jettisoned) continue;
        const m = new THREE.Mesh(storeGeo[s.store], storeMat[s.store]);
        m.position.set(s.x, s.y - 0.25, s.z - 0.1);
        if (s.store !== 'm299') m.rotation.x = Math.PI / 2;
        m.castShadow = true; g.add(m); storeMeshes.push(m);
      }
    },
  };
}
