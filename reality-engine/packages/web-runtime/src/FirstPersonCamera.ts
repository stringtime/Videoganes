import { UniversalCamera, Vector3, type Scene } from '@babylonjs/core';
import type { Vec3 } from '@reality/engine-core';
import { applyLookDelta, clampPitch, lookDirection, wrapAngle } from './firstPersonMath.js';

export interface FirstPersonCameraOptions {
  /** Eye height above the followed position (meters). */
  eyeHeight?: number;
  /** Vertical field of view (radians). */
  fov?: number;
  /** Radians per pixel of mouse movement. */
  sensitivity?: number;
  initialYaw?: number;
}

/**
 * First-person view: pointer-lock mouse look, recoil kick, camera shake and
 * head bob. The camera never moves on its own; a frame system calls
 * `update(position, dt, speed)` with the interpolated body position.
 *
 * If pointer lock is unavailable (sandboxed iframes, some mobile browsers),
 * `freeLook` lets plain mouse movement over the canvas steer the view.
 */
export class FirstPersonCamera {
  readonly camera: UniversalCamera;
  yaw: number;
  pitch = 0;
  /** Extra roll (radians), e.g. when the player is down. */
  roll = 0;
  eyeHeight: number;
  sensitivity: number;
  /** Mouse look is applied only while enabled (disable in menus). */
  enabled = true;
  /** Steer with unlocked mouse movement over the canvas. */
  freeLook = false;
  private shakeAmount = 0;
  private bobPhase = 0;
  private readonly controller = new AbortController();
  private readonly lockListeners = new Set<(locked: boolean) => void>();

  constructor(
    scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    options: FirstPersonCameraOptions = {},
  ) {
    this.eyeHeight = options.eyeHeight ?? 1.62;
    this.sensitivity = options.sensitivity ?? 0.0024;
    this.yaw = options.initialYaw ?? 0;
    const camera = new UniversalCamera('first-person-camera', new Vector3(0, this.eyeHeight, 0), scene);
    camera.inputs.clear();
    camera.minZ = 0.05;
    camera.fov = options.fov ?? 1.2;
    this.camera = camera;

    const signal = this.controller.signal;
    document.addEventListener(
      'pointerlockchange',
      () => {
        const locked = this.locked;
        for (const listener of this.lockListeners) listener(locked);
      },
      { signal },
    );
    document.addEventListener(
      'mousemove',
      (event) => {
        if (!this.enabled) return;
        if (!this.locked && !(this.freeLook && this.canvas.matches(':hover'))) return;
        this.look(event.movementX, event.movementY);
      },
      { signal },
    );
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Must be called from a user gesture (click/keydown). Resolves to whether the lock was granted. */
  requestLock(): Promise<boolean> {
    try {
      const result = this.canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) return result.then(() => true, () => false);
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  /** Subscribe to pointer-lock changes. Returns an unsubscribe function. */
  onLockChange(listener: (locked: boolean) => void): () => void {
    this.lockListeners.add(listener);
    return () => this.lockListeners.delete(listener);
  }

  look(dx: number, dy: number): void {
    const next = applyLookDelta(this.yaw, this.pitch, dx, dy, this.sensitivity);
    this.yaw = next.yaw;
    this.pitch = next.pitch;
  }

  /** Recoil: tilt the view up and jitter sideways. */
  kick(pitchUp: number, yawJitter = 0): void {
    this.pitch = clampPitch(this.pitch + pitchUp);
    this.yaw = wrapAngle(this.yaw + yawJitter);
  }

  shake(amount: number): void {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  /** Unit view direction. */
  forward(): Vec3 {
    return lookDirection(this.yaw, this.pitch);
  }

  /**
   * Place the eye above `position`.
   * @param speed horizontal body speed (m/s), drives the head bob
   */
  update(position: Readonly<Vec3>, frameSeconds: number, speed = 0): void {
    this.bobPhase += speed * frameSeconds * 1.6;
    const bob = Math.sin(this.bobPhase) * 0.04 * Math.min(1, speed / 6);
    const s = this.shakeAmount;
    this.shakeAmount = Math.max(0, s - frameSeconds * 1.5);
    const jitter = (): number => (Math.random() * 2 - 1) * s;
    this.camera.position.set(
      position.x + jitter() * 0.3,
      position.y + this.eyeHeight + bob + jitter() * 0.2,
      position.z + jitter() * 0.3,
    );
    this.camera.rotation.set(-this.pitch, this.yaw, this.roll);
  }

  /** Current head-bob phase, for syncing a view model. */
  get bob(): number {
    return this.bobPhase;
  }

  dispose(): void {
    this.controller.abort();
    this.lockListeners.clear();
    this.releaseLock();
    this.camera.dispose();
  }
}
