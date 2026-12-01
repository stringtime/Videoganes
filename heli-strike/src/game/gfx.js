// Shared rendering helpers: physically motivated height fog (aerial
// perspective) patched into every Three.js material, the HDRI sky dome,
// image based lighting and small procedural texture generators.
//
// Sky photographs and terrain textures: Poly Haven (CC0), see assets/CREDITS.txt.
import * as THREE from 'three';

// Global sun direction (world space, pointing TO the sun). Matches the sun
// position in the "kloofendal 48d" sky photograph.
export const SUN_DIR = new THREE.Vector3(0.5547, 0.7415, 0.3775).normalize();
export const FOG_BASE = 1100; // m, height where fog density = fogNear

let fogInstalled = false;
// Height fog: density(h) = d0 * exp(-k (h - FOG_BASE)), integrated
// analytically along the view ray. THREE.Fog is re-used as the parameter
// carrier: fog.near = d0 (1/m), fog.far = k (1/m).
export function installFog() {
  if (fogInstalled) return; fogInstalled = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogWorld;\n#endif';
  C.fog_vertex = `#ifdef USE_FOG
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
#endif`;
  const s = SUN_DIR;
  C.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * length(vFogWorld - cameraPosition));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  #else
    vec3 fRd = vFogWorld - cameraPosition; float fDist = length(fRd);
    float fK = fogFar; float fDy = fRd.y * fK;
    float fInt = fogNear * exp(-fK * (cameraPosition.y - ${FOG_BASE.toFixed(1)})) * fDist * (abs(fDy) > 1e-4 ? (1.0 - exp(-fDy)) / fDy : 1.0);
    float fogFactor = 1.0 - exp(-max(fInt, 0.0));
    float fSun = pow(max(dot(fRd / max(fDist, 1.0), vec3(${s.x.toFixed(4)}, ${s.y.toFixed(4)}, ${s.z.toFixed(4)})), 0.0), 7.0);
    vec3 fCol = fogColor * (1.0 + fSun * vec3(0.9, 0.7, 0.4));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, fogFactor);
  #endif
#endif`;
}

// ------------------------------------------------------------------ sky
// Sky photographs are stored as the upper hemisphere (equirectangular,
// row 0 = zenith) in gamma 2.2; "scale" restores the linear radiance.
export const SKIES = {
  clear: { file: 'assets/sky/clear.jpg', scale: 3.0355, sun: [0.5547, 0.7415, 0.3775] },
  hot: { file: 'assets/sky/hot.jpg', scale: 2.7421, sun: [0.5911, 0.6812, 0.4321] },
  overcast: { file: 'assets/sky/overcast.jpg', scale: 4.57, sun: [0.8008, 0.3919, 0.4529] },
};

export function skyYaw(sunInTex) {
  // rotation that maps world SUN_DIR azimuth onto the sun azimuth of the photo
  return Math.atan2(sunInTex[2], sunInTex[0]) - Math.atan2(SUN_DIR.z, SUN_DIR.x);
}

export function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: {
      skyA: { value: null }, skyB: { value: null }, mixB: { value: 0 },
      scaleA: { value: 1 }, scaleB: { value: 1 }, yawA: { value: 0 }, yawB: { value: 0 },
      gain: { value: 1 }, tint: { value: new THREE.Color(1, 1, 1) },
      sunDir: { value: SUN_DIR.clone() }, sunColor: { value: new THREE.Color(1, 0.95, 0.88) }, sunDisc: { value: 1 },
      hazeColor: { value: new THREE.Color(0.6, 0.65, 0.72) }, hazeAmount: { value: 0.5 }, groundColor: { value: new THREE.Color(0.1, 0.1, 0.08) },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform sampler2D skyA; uniform sampler2D skyB; uniform float mixB;
      uniform float scaleA; uniform float scaleB; uniform float yawA; uniform float yawB; uniform float gain; uniform vec3 tint;
      uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunDisc; uniform vec3 hazeColor; uniform float hazeAmount; uniform vec3 groundColor;
      varying vec3 vDir;
      vec3 sampleSky(sampler2D t, float yaw, vec3 d){
        float c = cos(yaw), s = sin(yaw);
        vec3 r = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
        float u = atan(r.z, r.x) * 0.15915494 + 0.5;
        float v = asin(clamp(r.y, 0.0, 1.0)) * 0.63661977;
        return texture2D(t, vec2(u, clamp(v, 0.003, 0.999))).rgb;
      }
      void main(){
        vec3 d = normalize(vDir);
        vec3 c = sampleSky(skyA, yawA, d) * scaleA;
        if (mixB > 0.001) c = mix(c, sampleSky(skyB, yawB, d) * scaleB, mixB);
        c *= gain * tint;
        // aerial haze towards the horizon, ground below
        float h = clamp(d.y, -1.0, 1.0);
        float haze = mix(1.0, hazeAmount, smoothstep(-0.05, 0.05, h)) * smoothstep(0.3, -0.05, h);
        c = mix(c, hazeColor, haze);
        c = mix(c, groundColor, smoothstep(-0.05, -0.6, h) * 0.35);
        float cs = dot(d, normalize(sunDir));
        c += sunColor * sunDisc * (smoothstep(0.99996, 0.99999, cs) * 60.0 + pow(max(cs, 0.0), 900.0) * 1.5 + pow(max(cs, 0.0), 40.0) * 0.08);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

// ------------------------------------------------------------------ textures
const texLoader = new THREE.TextureLoader();
export function loadTex(url, { srgb = true, repeat = true, aniso = 8, flipY = true } = {}) {
  return new Promise((res, rej) => {
    texLoader.load(url, (t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso; t.flipY = flipY; t.needsUpdate = true;
      res(t);
    }, undefined, rej);
  });
}

// Tileable value-noise texture (4 independent channels)
export function makeNoiseTexture(size = 256, seed = 1) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const data = new Uint8Array(size * size * 4);
  for (let ch = 0; ch < 4; ch++) {
    const acc = new Float32Array(size * size);
    let amp = 1, tot = 0;
    for (let oct = 0; oct < 5; oct++) {
      const P = 4 << oct; // lattice period
      const lat = new Float32Array(P * P); for (let i = 0; i < P * P; i++) lat[i] = rnd();
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * P, fy = (y / size) * P;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const a = lat[(iy % P) * P + (ix % P)], b = lat[(iy % P) * P + ((ix + 1) % P)];
        const c = lat[((iy + 1) % P) * P + (ix % P)], d = lat[((iy + 1) % P) * P + ((ix + 1) % P)];
        acc[y * size + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
      }
      tot += amp; amp *= 0.55;
    }
    for (let i = 0; i < size * size; i++) data[i * 4 + ch] = Math.max(0, Math.min(255, Math.round(((acc[i] / tot - 0.5) * 1.9 + 0.5) * 255)));
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// Canvas helper returning a texture
export function canvasTexture(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Speckle / grime drawing used by several procedural textures
export function speckle(x, w, h, n, r, colors, rand) {
  for (let i = 0; i < n; i++) {
    x.fillStyle = colors[Math.floor(rand() * colors.length)];
    x.globalAlpha = 0.05 + rand() * 0.25;
    const rr = r * (0.3 + rand());
    x.beginPath(); x.arc(rand() * w, rand() * h, rr, 0, Math.PI * 2); x.fill();
  }
  x.globalAlpha = 1;
}

// World-space triplanar material (no UVs needed): used for buildings,
// barriers and ground vehicles. `map` is sampled at `scale` metres per tile.
export function triplanarMaterial({ map, normalMap = null, scale = 2, color = 0xffffff, roughness = 0.9, metalness = 0, noise = null, grime = 0.35, normalScale = 1, objectSpace = false }) {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  m.userData.tri = true;
  m.onBeforeCompile = (s) => {
    s.uniforms.triMap = { value: map }; s.uniforms.triNor = { value: normalMap }; s.uniforms.triScale = { value: 1 / scale };
    s.uniforms.triNoise = { value: noise }; s.uniforms.triGrime = { value: grime }; s.uniforms.triNS = { value: normalScale };
    s.vertexShader = 'varying vec3 vTriW; varying vec3 vTriN;\n' + s.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 tw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        tw = instanceMatrix * tw;
      #endif
      vec3 tn = objectNormal;
      #ifdef USE_INSTANCING
        tn = mat3(instanceMatrix) * tn;
      #endif
      #ifdef TRI_OBJECT
        vTriW = tw.xyz; vTriN = normalize(tn);
      #else
        vTriW = (modelMatrix * tw).xyz; vTriN = normalize(mat3(modelMatrix) * tn);
      #endif
      }`);
    if (objectSpace) s.vertexShader = '#define TRI_OBJECT\n' + s.vertexShader;
    s.fragmentShader = `uniform sampler2D triMap; uniform sampler2D triNor; uniform float triScale; uniform sampler2D triNoise; uniform float triGrime; uniform float triNS;
      varying vec3 vTriW; varying vec3 vTriN;\n` + s.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 tBw = pow(abs(normalize(vTriN)), vec3(4.0)); tBw /= (tBw.x + tBw.y + tBw.z);
        vec3 tP = vTriW * triScale;
        vec3 tC = texture2D(triMap, tP.zy).rgb * tBw.x + texture2D(triMap, tP.xz).rgb * tBw.y + texture2D(triMap, tP.xy).rgb * tBw.z;
        float tG = texture2D(triNoise, vTriW.xz * 0.11 + vTriW.y * 0.07).r * 0.6 + texture2D(triNoise, vTriW.xy * 0.03).g * 0.4;
        tC *= mix(1.0, smoothstep(0.15, 0.85, tG) * 0.55 + 0.6, triGrime);
        diffuseColor.rgb *= tC;`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef TRI_NORMAL
        {
          vec3 Nw = normalize(vTriN);
          vec3 nX = texture2D(triNor, tP.zy).xyz * 2.0 - 1.0; vec3 nY = texture2D(triNor, tP.xz).xyz * 2.0 - 1.0; vec3 nZ = texture2D(triNor, tP.xy).xyz * 2.0 - 1.0;
          nX.xy *= triNS; nY.xy *= triNS; nZ.xy *= triNS;
          nX = vec3(nX.xy + Nw.zy, abs(nX.z) * Nw.x); nY = vec3(nY.xy + Nw.xz, abs(nY.z) * Nw.y); nZ = vec3(nZ.xy + Nw.xy, abs(nZ.z) * Nw.z);
          vec3 nW = normalize(nX.zyx * tBw.x + nY.xzy * tBw.y + nZ.xyz * tBw.z);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }
        #endif`);
    if (normalMap && !objectSpace) s.fragmentShader = '#define TRI_NORMAL\n' + s.fragmentShader; // object space: no normal map
  };
  m.customProgramCacheKey = () => 'tri' + (normalMap ? 'N' : '') + (objectSpace ? 'O' : '');
  return m;
}
