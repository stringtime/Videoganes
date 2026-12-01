// External store definitions (Außenlasten) and preset loadouts.
// Mass in kg, dragArea added to forward drag (m^2).

export const STORES = {
  empty:  { id: 'empty',  label: 'LEER', mass: 0, drag: 0 },
  m261:   { id: 'm261',   label: 'M261 19×HYDRA', type: 'rockets', launcherMass: 36, capacity: 19, drag: 0.32 },
  m299:   { id: 'm299',   label: 'M299 4×HELLFIRE', type: 'missiles', launcherMass: 66, capacity: 4, drag: 0.22 },
  tank:   { id: 'tank',   label: 'AUX-TANK 230 GAL', type: 'fuel', launcherMass: 62, capacity: 690, drag: 0.38 },
};

// Station order: 1 (outer left), 2 (inner left), 3 (inner right), 4 (outer right)
export const LOADOUTS = [
  { id: 'standard', label: 'Standard', desc: '8 Hellfire, 38 Raketen, volle Kanone', stations: ['m299', 'm261', 'm261', 'm299'] },
  { id: 'antiarmor', label: 'Panzerjagd', desc: '16 Hellfire – schwer, wenig Leistungsreserve', stations: ['m299', 'm299', 'm299', 'm299'] },
  { id: 'rockets', label: 'Raketen', desc: '76 Raketen für Flächenziele', stations: ['m261', 'm261', 'm261', 'm261'] },
  { id: 'ferry', label: 'Reichweite', desc: '2 Zusatztanks, 4 Hellfire, 19 Raketen', stations: ['m299', 'tank', 'm261', 'tank'] },
  { id: 'light', label: 'Leicht', desc: '4 Hellfire, 19 Raketen – viel Reserve', stations: ['m299', 'empty', 'm261', 'empty'] },
];

// Build per-station state from a loadout. Asymmetric loads shift the lateral CG.
export function buildStations(loadoutId, stationDefs) {
  const lo = LOADOUTS.find((l) => l.id === loadoutId) || LOADOUTS[0];
  return stationDefs.map((def, i) => {
    const s = STORES[lo.stations[i]] || STORES.empty;
    return {
      id: def.id, x: def.x, y: def.y, z: def.z,
      store: s.id, type: s.type || null, label: s.label,
      launcherMass: s.launcherMass || 0, drag: s.drag || 0,
      count: s.type === 'fuel' ? 0 : (s.capacity || 0),
      fuel: s.type === 'fuel' ? s.capacity : 0, capacity: s.capacity || 0,
      jettisoned: false,
    };
  });
}

export const ROUND_MASS = { rockets: 11.2, missiles: 49 };

export function stationMass(st) {
  if (st.jettisoned) return 0;
  return st.launcherMass + (ROUND_MASS[st.type] || 0) * st.count + st.fuel;
}
