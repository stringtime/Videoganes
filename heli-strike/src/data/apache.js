// AH-64D "Apache" vehicle definition.
// All flight-model parameters live here, so a new helicopter is added by
// writing another data file with the same shape (see README: "Neuer Hubschrauber").
// Values are game-tuned approximations of public AH-64D figures, not
// manufacturer data.

export const APACHE = {
  id: 'ah64d',
  name: 'AH-64D Apache',
  crew: 2,

  mass: {
    empty: 5600,          // kg (empty 5165 + mission equipment, armour, FCR)
    crew: 190,            // kg (two crew + kit)
    maxGross: 10433,      // kg
    // Inertia (kg m^2) at reference mass; scaled linearly with actual mass
    refMass: 8000,
    inertia: { pitch: 38000, yaw: 34000, roll: 9500 },
  },

  fuel: {
    // internal tanks, kg (JP-8, 0.8 kg/l)
    tanks: [
      { id: 'fwd', label: 'VORN', capacity: 470, z: -1.2 },
      { id: 'aft', label: 'HINTEN', capacity: 660, z: 1.4 },
    ],
    sfc: 0.30,            // kg per kWh, specific fuel consumption
    idleFlow: 90,         // kg/h per running engine at idle
  },

  rotor: {
    radius: 7.315,
    blades: 4,
    omega: 30.26,         // rad/s at 100% Nr (289 rpm)
    inertia: 2600,        // kg m^2 (rotor system, for Nr dynamics)
    hubHeight: 1.95,      // m above CG
    thrustMax: 152000,    // N at collective 1.0, sea level, 100% Nr
    inflowLoss: 0.042,    // thrust fraction lost per m/s of upward axial air flow
    descentGain: 0.05,    // thrust fraction gained per m/s of descent through the disc
    etlGain: 0.12,        // extra thrust efficiency in translational lift
    etlRange: [5, 13],    // m/s airspeed band where ETL builds up
    groundEffectMax: 0.14,// max extra thrust in ground effect
    induced_k: 1.15,      // induced power factor
    profilePower: 310,    // kW at sea level, hover
    tailPowerFrac: 0.09,  // tail rotor power as fraction of main induced power
    discTiltPerCyclic: 2.5, // deg of extra thrust tilt per unit cyclic (crisp response)
    vrs: { descent: 4.5, maxAirspeed: 9, thrustLoss: 0.28 },
    nrLimits: { low: 0.95, lowWarn: 0.92, stall: 0.72, high: 1.06, overspeed: 1.1 },
  },

  engines: {
    count: 2,
    label: 'T700-GE-701C',
    maxPower: 1409,       // kW per engine, sea level ISA, contingency
    spoolTime: 0.7,       // s, power response time constant
    startTime: 14,        // s from start to idle (automated start sequence)
    tgtLimit: 867,        // deg C
    torqueRef: 2400,      // kW = 100% total torque (transmission limit, dual engine)
    transmissionLimit: 1.15, // torque fraction beyond which transmission damage accumulates
  },

  // Control power: angular acceleration (rad/s^2) at full input,
  // natural rate damping (1/s). Full-stick steady rates ≈ power / damping.
  controls: {
    pitch: { power: 1.25, damping: 2.0 },
    roll:  { power: 4.4,  damping: 4.0 },
    yaw:   { power: 1.5,  damping: 1.1 },
    servoLag: 0.05,       // s, actuator response
    // Aerodynamic couplings
    speedStability: 0.010,   // nose-up rad/s^2 per m/s forward airspeed (flapback)
    dihedral: 0.035,         // roll-away rad/s^2 per m/s lateral airspeed
    cgMoment: 0.4,           // game scale for CG-offset pitch/roll moments
    weathervane: 0.0042,     // yaw rad/s^2 per (m/s lateral * m/s airspeed) / 10
    finDamping: 0.012,       // extra yaw damping per m/s airspeed
    torqueYaw: 0.9,          // yaw accel (rad/s^2) at 100% torque from main rotor reaction
    pedalNeutralTorque: 0.65,// torque fraction balanced by tail rotor at neutral pedal
  },

  aero: {
    // Fuselage drag area Cd*A (m^2) along body axes
    dragArea: { fwd: 3.0, side: 16, vert: 22 },
    rotorDrag: { fwd: 0.008, side: 0.028 }, // linear rotor H-force (1/s, scaled by mass)
    vne: 365 / 3.6,       // m/s
  },

  // Landing gear contact points in body coordinates (m, relative to CG)
  gear: {
    points: [
      { id: 'L', x: -1.0, y: -1.9, z: -1.6 },
      { id: 'R', x: 1.0, y: -1.9, z: -1.6 },
      { id: 'T', x: 0, y: -1.65, z: 9.3 },
    ],
    spring: 260000,       // N/m per point
    damper: 36000,        // N s/m
    rollFriction: 0.06,
    brakeFriction: 0.7,
    sideFriction: 0.8,
    safeSink: 3.0,        // m/s touchdown without damage
    crashSink: 7.0,       // m/s destroys the gear and damages the airframe
  },

  // Collision skin for the airframe, used against terrain
  hull: [
    { x: 0, y: -0.6, z: -6.5 },  // nose sensor (TADS)
    { x: 0, y: 1.0, z: 7.0 },    // tail boom
    { x: 0, y: 1.6, z: 11.2 },   // tail fin / tail rotor
  ],

  weapons: {
    gun: { id: 'gun', label: '30MM', rounds: 1200, mass: 0.34, rate: 625 / 60, muzzle: 805, dmg: 26, splash: 3, spread: 0.0045,
      azLimit: 110, elUp: 11, elDown: -60, offset: { x: 0, y: -1.45, z: -3.9 } },
    rockets: { id: 'rkt', label: 'RKT', mass: 11.2, speed: 680, dmg: 160, splash: 12, spread: 0.006 },
    missiles: { id: 'msl', label: 'MSL', mass: 49, speed: 420, dmg: 900, splash: 9, range: 8000, minRange: 500, turn: 2.4 },
    flares: { count: 30 },
  },

  // External stations (Außenlasten): x/z position in body frame
  stations: [
    { id: 1, x: -2.55, y: -0.65, z: -0.3 },
    { id: 2, x: -1.75, y: -0.65, z: -0.3 },
    { id: 3, x: 1.75, y: -0.65, z: -0.3 },
    { id: 4, x: 2.55, y: -0.65, z: -0.3 },
  ],

  // Body-space eye point of the pilot (rear, raised seat) and gunner (front seat)
  cockpit: { eye: { x: 0, y: 0.95, z: -1.55 } },
};

export const ENGINE_STATES = ['OFF', 'IDLE', 'FLY'];
