// Default control bindings. Every action can hold two bindings
// (primary / alternative). Codes are physical key codes (KeyboardEvent.code),
// so the layout is position-based on QWERTZ and QWERTY keyboards alike.
// Gamepad indices follow the W3C "standard" mapping (Xbox and PlayStation).

export const AXIS_ACTIONS = {
  cyclicPitch: 'Cyclic vor/zurück',
  cyclicRoll: 'Cyclic links/rechts',
  pedals: 'Pedale (Gieren)',
  collective: 'Collective (steigen/sinken)',
  collectiveAbs: 'Collective absolut (Schubhebel)',
  lookX: 'Blick horizontal',
  lookY: 'Blick vertikal',
};

export const BUTTON_ACTIONS = {
  fire: 'Waffe abfeuern',
  weaponNext: 'Nächste Waffe',
  weaponGun: 'Kanone 30 mm',
  weaponRocket: 'Raketen',
  weaponMissile: 'Hellfire',
  lockTarget: 'Ziel erfassen / lösen',
  flare: 'Täuschkörper',
  masterArm: 'Master Arm',
  trimSet: 'Trimmung setzen',
  trimReset: 'Trimmung zurücksetzen',
  assistCycle: 'Assistenzstufe wechseln',
  view: 'Cockpit / Außenkamera',
  centerView: 'Blick zentrieren',
  freeLook: 'Freier Blick (halten)',
  zoomIn: 'Zoom +',
  zoomOut: 'Zoom −',
  interact: 'Cockpit-Bedienmodus',
  click: 'Cockpit-Element bedienen',
  radioMenu: 'Funkmenü',
  ackCaution: 'Warnungen quittieren',
  startEngines: 'Triebwerke anlassen (Automatik)',
  parkBrake: 'Parkbremse',
  landingLight: 'Landescheinwerfer',
  mfdLeft: 'Linkes MFD: nächste Seite',
  mfdRight: 'Rechtes MFD: nächste Seite',
  jettison: 'Notabwurf Außenlasten (2× drücken)',
  pause: 'Pause / Menü',
  hudToggle: 'HUD ein/aus',
  radio1: 'Funk 1', radio2: 'Funk 2', radio3: 'Funk 3', radio4: 'Funk 4',
};

const k = (code) => ({ type: 'key', code });
const keys = (neg, pos) => ({ type: 'keys', neg, pos });
const pa = (index, invert = false) => ({ type: 'padAxis', index, invert });
const pb = (button) => ({ type: 'pad', button });
const mb = (button) => ({ type: 'mouse', button });

export const DEFAULT_BINDINGS = {
  axes: {
    // third slot: additional keyboard keys (not shown in the binding table)
    cyclicPitch: [keys('KeyS', 'KeyW'), pa(3, true), keys('ArrowDown', 'ArrowUp')],
    cyclicRoll: [keys('KeyA', 'KeyD'), pa(2), keys('ArrowLeft', 'ArrowRight')],
    pedals: [keys('KeyQ', 'KeyE'), pa(0)],
    // Space / X instead of Shift / Ctrl: Ctrl+W would close the browser tab
    collective: [keys('KeyX', 'Space'), pa(1, true), keys('ControlLeft', 'ShiftLeft')],
    collectiveAbs: [null, null],
    lookX: [{ type: 'mouseAxis', axis: 'x' }, null],
    lookY: [{ type: 'mouseAxis', axis: 'y' }, null],
  },
  buttons: {
    fire: [mb(0), pb(7)],
    weaponNext: [k('KeyF'), pb(5)],
    weaponGun: [k('Digit1'), null],
    weaponRocket: [k('Digit2'), null],
    weaponMissile: [k('Digit3'), null],
    lockTarget: [mb(2), pb(6)],
    flare: [k('KeyC'), pb(4)],
    masterArm: [k('KeyM'), null],
    trimSet: [k('KeyT'), pb(2)],
    trimReset: [k('KeyY'), null],
    assistCycle: [k('KeyL'), null],
    view: [k('KeyV'), pb(3)],
    centerView: [k('KeyB'), pb(10)],
    freeLook: [k('AltLeft'), pb(11)],
    zoomIn: [{ type: 'wheel', dir: -1 }, pb(12)],
    zoomOut: [{ type: 'wheel', dir: 1 }, pb(13)],
    interact: [k('Tab'), pb(8)],
    click: [mb(0), pb(0)],
    radioMenu: [k('KeyR'), pb(14)],
    ackCaution: [k('Backspace'), pb(15)],
    startEngines: [k('KeyI'), null],
    parkBrake: [k('KeyP'), null],
    landingLight: [k('KeyO'), null],
    mfdLeft: [k('BracketLeft'), null],
    mfdRight: [k('BracketRight'), null],
    jettison: [k('KeyJ'), null],
    pause: [k('Escape'), pb(9)],
    hudToggle: [k('KeyH'), null],
    radio1: [k('F1'), null], radio2: [k('F2'), null], radio3: [k('F3'), null], radio4: [k('F4'), null],
  },
};

// Per-axis shaping defaults by device: sens, dead zone, curve (0 = linear, 1 = cubic), invert
export const DEFAULT_AXIS_SETTINGS = {
  pad: {
    cyclicPitch: { sens: 1, dz: 0.1, curve: 0.45, invert: false },
    cyclicRoll: { sens: 1, dz: 0.1, curve: 0.45, invert: false },
    pedals: { sens: 1, dz: 0.15, curve: 0.35, invert: false },
    collective: { sens: 1, dz: 0.15, curve: 0.2, invert: false },
    collectiveAbs: { sens: 1, dz: 0.02, curve: 0, invert: false },
    lookX: { sens: 1, dz: 0.12, curve: 0.3, invert: false },
    lookY: { sens: 1, dz: 0.12, curve: 0.3, invert: false },
  },
  kbm: {
    cyclicPitch: { sens: 0.75, dz: 0, curve: 0, invert: false },
    cyclicRoll: { sens: 0.75, dz: 0, curve: 0, invert: false },
    pedals: { sens: 0.8, dz: 0, curve: 0, invert: false },
    collective: { sens: 1, dz: 0, curve: 0, invert: false },
    collectiveAbs: { sens: 1, dz: 0, curve: 0, invert: false },
    lookX: { sens: 1, dz: 0, curve: 0, invert: false },
    lookY: { sens: 1, dz: 0, curve: 0, invert: false },
  },
};

// Switchable control helpers
export const DEFAULT_HELPERS = {
  keyboardSmoothing: true,   // keys ramp axes instead of jumping to full deflection
  keyRampTime: 0.35,         // s to full deflection
  mouseFlight: false,        // mouse moves the cyclic instead of the view
  mouseFlightSens: 1,
  freeLookToggle: false,     // free-look button toggles instead of hold
  aimAssist: true,           // gun and lock snap to nearest target near the sight
  invertLookY: false,
  vibration: true,           // gamepad rumble (where supported)
  touchMode: 'auto',         // on-screen controller: auto (touch devices) / on / off
  touchLayout: 'one',        // one: one stick flies, height held automatically / easy: two sticks / pro: gamepad mode 2
  touchLayoutV: 2,          // v2: one-stick layout became the default
  touchSize: 1,
  coach: true,               // flight school hints during the mission
  autoArm: true,             // fire button arms the weapons when still SAFE
};

export const PAD_LABELS = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D↑', 'D↓', 'D←', 'D→', 'Xbox'],
  playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→', 'PS'],
  generic: ['B0', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10', 'B11', 'B12', 'B13', 'B14', 'B15', 'B16'],
};
export const PAD_AXIS_LABELS = ['Linker Stick ↔', 'Linker Stick ↕', 'Rechter Stick ↔', 'Rechter Stick ↕'];
