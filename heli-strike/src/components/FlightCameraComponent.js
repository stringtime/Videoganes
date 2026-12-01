// FlightCameraComponent
// Cockpit camera (head look with mouse / gamepad, zoom, vibration and
// g-force head movement) as the main view; external chase / orbit camera
// available at any time.
import * as THREE from 'three';
import { clamp, damp, DEG } from '../core/math.js';

export class FlightCameraComponent {
  constructor(camera, cockpitRoot) {
    this.camera = camera;
    this.cockpit = cockpitRoot;
    this.mode = 'cockpit';
    this.head = { yaw: 0, pitch: -4 * DEG, tyaw: 0, tpitch: -4 * DEG };
    this.fov = 70; this.baseFov = 70; this.zoom = 1;
    this.orbit = { yaw: Math.PI, pitch: 0.25, dist: 26 };
    this.chase = new THREE.Vector3();
    this.shake = 0;
    this.headOffset = new THREE.Vector3();
    this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._v = new THREE.Vector3();
  }

  toggle() { this.mode = this.mode === 'cockpit' ? 'chase' : this.mode === 'chase' ? 'orbit' : 'cockpit'; return this.mode; }
  center() { this.head.tyaw = 0; this.head.tpitch = -4 * DEG; this.orbit.yaw = Math.PI; this.orbit.pitch = 0.25; }

  // Direction the pilot is looking, in body frame (for HMD-slaved gun)
  headDirBody(out = new THREE.Vector3()) {
    this._e.set(this.head.pitch, this.head.yaw, 0, 'YXZ');
    return out.set(0, 0, -1).applyEuler(this._e);
  }

  update(dt, { st, heliQuat, heliPos, eyeLocal, vibration, gload, accel, interacting, ground }) {
    const look = st.look || { dx: 0, dy: 0, padX: 0, padY: 0 };
    if (st.pressed.has('zoomIn') && !interacting) this.zoom = clamp(this.zoom * 1.35, 1, 6);
    if (st.pressed.has('zoomOut') && !interacting) this.zoom = clamp(this.zoom / 1.35, 1, 6);
    if (st.pressed.has('centerView')) this.center();
    const cam = this.camera;
    if (this.mode === 'cockpit') {
      if (!interacting) {
        this.head.tyaw = clamp(this.head.tyaw - look.dx / this.zoom - look.padX * dt * 2.2, -150 * DEG, 150 * DEG);
        this.head.tpitch = clamp(this.head.tpitch - look.dy / this.zoom + look.padY * dt * 1.6, -75 * DEG, 60 * DEG);
      }
      this.head.yaw = damp(this.head.yaw, this.head.tyaw, 22, dt);
      this.head.pitch = damp(this.head.pitch, this.head.tpitch, 22, dt);
      // head moves with acceleration (g-force feel) and leans when looking back
      const lean = Math.abs(this.head.yaw) > 90 * DEG ? Math.sign(this.head.yaw) * -0.08 : 0;
      const tx = clamp(-(accel?.x || 0) * 0.004, -0.04, 0.04) + lean;
      const ty = clamp(-((gload || 1) - 1) * 0.025, -0.05, 0.05);
      const tz = clamp((accel?.z || 0) * 0.003, -0.04, 0.04);
      this.headOffset.set(damp(this.headOffset.x, tx, 6, dt), damp(this.headOffset.y, ty, 6, dt), damp(this.headOffset.z, tz, 6, dt));
      // cockpit group sits at eye point in body frame
      this.cockpit.position.copy(eyeLocal).applyQuaternion(heliQuat).add(heliPos);
      this.cockpit.quaternion.copy(heliQuat);
      this.cockpit.visible = true;
      cam.position.copy(this.headOffset).applyQuaternion(heliQuat).add(this.cockpit.position);
      this._e.set(this.head.pitch, this.head.yaw, 0, 'YXZ');
      cam.quaternion.copy(heliQuat).multiply(this._q.setFromEuler(this._e));
      const vib = vibration + this.shake;
      if (vib > 0) { cam.rotateX((Math.random() - 0.5) * vib * 0.004); cam.rotateY((Math.random() - 0.5) * vib * 0.004); }
      this.fov = this.baseFov / this.zoom;
    } else {
      this.cockpit.visible = false;
      if (!interacting) {
        this.orbit.yaw -= look.dx + look.padX * dt * 2;
        this.orbit.pitch = clamp(this.orbit.pitch + look.dy + look.padY * dt * 1.5, -0.3, 1.3);
      }
      const fwd = this._v.set(0, 0, -1).applyQuaternion(heliQuat); fwd.y = 0; fwd.normalize();
      const heading = Math.atan2(-fwd.x, -fwd.z);
      const yaw = this.mode === 'chase' ? heading + this.orbit.yaw : this.orbit.yaw;
      const dist = this.orbit.dist / Math.sqrt(this.zoom);
      const target = new THREE.Vector3(
        heliPos.x + Math.sin(yaw) * Math.cos(this.orbit.pitch) * dist,
        heliPos.y + Math.sin(this.orbit.pitch) * dist + 3,
        heliPos.z + Math.cos(yaw) * Math.cos(this.orbit.pitch) * dist,
      );
      const gmin = ground(target.x, target.z) + 2;
      if (target.y < gmin) target.y = gmin;
      if (this.mode === 'chase') this.chase.lerp(target, 1 - Math.exp(-dt * 6)); else this.chase.copy(target);
      cam.position.copy(this.chase);
      if (this.shake > 0) cam.position.addScalar((Math.random() - 0.5) * this.shake * 0.3);
      cam.lookAt(heliPos.x, heliPos.y + 1.5, heliPos.z);
      this.fov = this.baseFov / Math.sqrt(this.zoom);
    }
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = damp(cam.fov, this.fov, 12, dt); cam.updateProjectionMatrix(); }
    this.shake = Math.max(0, this.shake - dt * 2);
  }
}
