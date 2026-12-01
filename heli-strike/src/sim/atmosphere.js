// Atmosphere: ISA density with temperature offset, wind with altitude
// profile, gusts, turbulence and terrain-induced up/downdrafts.
// Pure module: works without DOM or Three.js.
import { V3, clamp, smoothNoise1, DEG } from '../core/math.js';
import { WEATHER } from '../data/weather.js';

const RHO0 = 1.225;

export class Atmosphere {
  constructor(weather = WEATHER.clear, terrain = null) {
    this.terrain = terrain; // { height(x,z) } or null (flat 0)
    this.time = 0;
    this.nx = smoothNoise1(11); this.ny = smoothNoise1(23); this.nz = smoothNoise1(37);
    this.gx = smoothNoise1(51); this.gz = smoothNoise1(67);
    this.setWeather(weather);
  }

  setWeather(w) {
    this.weather = { ...w };
    // wind TO vector (horizontal unit) from FROM direction
    const a = w.windDir * DEG;
    this.windTo = new V3(-Math.sin(a), 0, Math.cos(a));
  }

  update(dt) { this.time += dt; }

  groundHeight(x, z) { return this.terrain ? this.terrain.height(x, z) : 0; }

  // Temperature (°C) at altitude h (m MSL)
  temperature(h) { return this.weather.temp - 0.0065 * h; }

  // Air density (kg/m^3) at altitude h, ISA lapse with weather temperature
  density(h) {
    const T0 = 273.15 + this.weather.temp;
    const T = T0 - 0.0065 * h;
    const p = Math.pow(1 - 0.0065 * h / 288.15, 5.2559); // pressure ratio (ISA pressure)
    return RHO0 * p * (288.15 / T);
  }

  densityAltitude(h) {
    const sigma = this.density(h) / RHO0;
    return (288.15 / 0.0065) * (1 - Math.pow(sigma, 0.2349));
  }

  // Wind (m/s, world frame, includes vertical component) at a point
  wind(p, out = new V3()) {
    const w = this.weather;
    const gh = this.groundHeight(p.x, p.z);
    const agl = Math.max(0, p.y - gh);
    // log-ish boundary layer: 60% at ground, 100% at 60 m, 130% at 600 m
    const prof = clamp(0.6 + 0.4 * Math.log10(1 + agl / 6), 0.6, 1.35);
    const t = this.time;
    const gust = w.gust * (0.6 * this.gx(t * 0.12) + 0.4 * this.gz(t * 0.31));
    const base = Math.max(0, w.windSpeed + gust) * prof;
    out.set(this.windTo.x * base, 0, this.windTo.z * base);

    // Turbulence: stronger near ground in strong wind, stronger over rough terrain
    let rough = 0;
    if (this.terrain) {
      const d = 60;
      const hx = this.groundHeight(p.x + d, p.z) - this.groundHeight(p.x - d, p.z);
      const hz = this.groundHeight(p.x, p.z + d) - this.groundHeight(p.x, p.z - d);
      const sx = hx / (2 * d), sz = hz / (2 * d);
      rough = clamp(Math.hypot(sx, sz) * 2.5, 0, 1.5);
      // orographic lift/sink: wind blowing up a slope lifts, lee side sinks
      const slopeAlongWind = sx * out.x + sz * out.z; // m/s vertical per unit
      const decay = Math.exp(-agl / 250);
      out.y += clamp(slopeAlongWind, -12, 12) * 0.8 * decay;
    }
    const nearGround = Math.exp(-agl / 120);
    const ti = w.turbulence * (0.6 + 0.04 * w.windSpeed) * (0.5 + 0.5 * nearGround + rough);
    const ts = t * (1.3 + 0.06 * w.windSpeed);
    out.x += this.nx(ts + p.x * 0.01) * ti * 2.2;
    out.z += this.nz(ts + p.z * 0.01) * ti * 2.2;
    out.y += this.ny(ts * 1.3 + p.y * 0.01) * ti * 1.6;
    return out;
  }

  sample(p) {
    return { density: this.density(p.y), temperature: this.temperature(p.y), wind: this.wind(p), densityAltitude: this.densityAltitude(p.y) };
  }
}

export { RHO0 };
