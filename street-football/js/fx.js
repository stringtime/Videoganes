'use strict';
/* Effekte: Partikelsysteme (Staub, Funken, Konfetti, Feuer-Schweif) und schwebende Texte. */
(function (SF) {
  const FX = SF.FX = {};

  class Particles {
    constructor(scene, max, { additive = false, map = null, gravity = 0, drag = 0.5 } = {}) {
      this.max = max; this.gravity = gravity; this.drag = drag;
      this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
      this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.size0 = new Float32Array(max);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('col', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
      this.mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: map || SF.Tex.square() }, scale: { value: 400 } },
        vertexShader: 'attribute float size; attribute vec4 col; varying vec4 vC; uniform float scale; void main(){ vC=col; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*scale/max(0.1,-mv.z); gl_Position = projectionMatrix*mv; }',
        fragmentShader: 'uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); float a = vC.a*t.a; if(a<0.01) discard; gl_FragColor = vec4(vC.rgb*t.rgb, a); }',
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
      scene.add(this.points); this.i = 0;
    }
    spawn(x, y, z, vx, vy, vz, color, life, size) {
      const i = this.i; this.i = (this.i + 1) % this.max;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      this.col[i * 4] = color.r; this.col[i * 4 + 1] = color.g; this.col[i * 4 + 2] = color.b; this.col[i * 4 + 3] = 1;
      this.life[i] = life; this.maxLife[i] = life; this.size0[i] = size; this.size[i] = size;
    }
    update(dt) {
      const d = Math.exp(-this.drag * dt);
      for (let i = 0; i < this.max; i++) {
        if (this.life[i] <= 0) { this.size[i] = 0; continue; }
        this.life[i] -= dt;
        const k = Math.max(0, this.life[i] / this.maxLife[i]);
        this.vel[i * 3 + 1] -= this.gravity * dt;
        this.vel[i * 3] *= d; this.vel[i * 3 + 1] *= d; this.vel[i * 3 + 2] *= d;
        this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
        this.col[i * 4 + 3] = Math.min(1, k * 2);
        this.size[i] = this.size0[i] * (0.4 + 0.6 * k);
      }
      const a = this.points.geometry.attributes; a.position.needsUpdate = true; a.col.needsUpdate = true; a.size.needsUpdate = true;
    }
    setScale(h) { this.mat.uniforms.scale.value = h * 0.9; }
  }
  FX.Particles = Particles;

  FX.create = function (scene) {
    const glowTex = SF.Tex.glow();
    const fx = {
      glow: new Particles(scene, 600, { additive: true, map: glowTex, gravity: -1.5, drag: 1.5 }),
      dust: new Particles(scene, 300, { map: glowTex, gravity: -0.3, drag: 2.5 }),
      confetti: new Particles(scene, 900, { gravity: 4, drag: 1.2 }),
    };
    const c = new THREE.Color();
    fx.update = (dt) => { fx.glow.update(dt); fx.dust.update(dt); fx.confetti.update(dt); };
    fx.setScale = (h) => { fx.glow.setScale(h); fx.dust.setScale(h); fx.confetti.setScale(h); };
    fx.dustPuff = (x, z, n = 6, col = '#b9b1a3') => {
      c.set(col);
      for (let i = 0; i < n; i++) fx.dust.spawn(x + (Math.random() - 0.5) * 0.3, 0.1, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2, c, 0.6 + Math.random() * 0.4, 0.35 + Math.random() * 0.3);
    };
    fx.sparks = (p, n = 14, col = '#ffd166', spd = 4) => {
      c.set(col);
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, b = Math.random() * 3.14; fx.glow.spawn(p.x, p.y, p.z, Math.cos(a) * Math.sin(b) * spd, Math.cos(b) * spd, Math.sin(a) * Math.sin(b) * spd, c, 0.3 + Math.random() * 0.4, 0.25 + Math.random() * 0.2); }
    };
    fx.trail = (p, col = '#ff7a1a', size = 0.55) => {
      c.set(col); fx.glow.spawn(p.x + (Math.random() - 0.5) * 0.1, p.y + (Math.random() - 0.5) * 0.1, p.z + (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.6, Math.random() * 0.8, (Math.random() - 0.5) * 0.6, c, 0.35 + Math.random() * 0.25, size);
    };
    fx.confettiBurst = (x, y, z, cols, n = 220) => {
      for (let i = 0; i < n; i++) {
        c.set(cols[i % cols.length]);
        fx.confetti.spawn(x + (Math.random() - 0.5) * 2, y, z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 9, 6 + Math.random() * 9, (Math.random() - 0.5) * 9, c, 2.5 + Math.random() * 1.5, 0.12 + Math.random() * 0.1);
      }
    };
    return fx;
  };
})(window.SF);
