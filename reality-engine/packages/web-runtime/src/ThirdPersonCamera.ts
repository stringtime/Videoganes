import { ArcRotateCamera, Vector3, type Scene } from '@babylonjs/core';
import type { Vec3 } from '@reality/engine-core';
import { arcAlphaToYaw, yawToArcAlpha } from './cameraMath.js';

export interface ThirdPersonCameraOptions {
  /** Height above the followed position the camera looks at. */
  targetHeight?: number;
  distance?: number;
  minDistance?: number;
  maxDistance?: number;
  /** Initial heading the camera looks toward (engine yaw). */
  initialYaw?: number;
  /** Follow smoothing; higher = snappier. 0 disables smoothing. */
  followSharpness?: number;
}

/** Orbit camera that follows a position. Mouse/touch drag rotates, wheel/pinch zooms. */
export class ThirdPersonCamera {
  readonly camera: ArcRotateCamera;
  private readonly targetHeight: number;
  private readonly followSharpness: number;
  private readonly desiredTarget = new Vector3();

  constructor(scene: Scene, canvas: HTMLCanvasElement, options: ThirdPersonCameraOptions = {}) {
    this.targetHeight = options.targetHeight ?? 1.4;
    this.followSharpness = options.followSharpness ?? 14;
    const camera = new ArcRotateCamera(
      'third-person-camera',
      yawToArcAlpha(options.initialYaw ?? 0),
      1.15,
      options.distance ?? 9,
      new Vector3(0, this.targetHeight, 0),
      scene,
    );
    camera.lowerRadiusLimit = options.minDistance ?? 3;
    camera.upperRadiusLimit = options.maxDistance ?? 24;
    camera.lowerBetaLimit = 0.25;
    camera.upperBetaLimit = 1.48; // just above the horizon, never below the ground
    camera.wheelDeltaPercentage = 0.01;
    camera.pinchDeltaPercentage = 0.004;
    camera.panningSensibility = 0; // no panning: the camera always follows the player
    camera.angularSensibilityX = 1500;
    camera.angularSensibilityY = 1500;
    camera.minZ = 0.1;
    // Keyboard is reserved for character control.
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    camera.attachControl(canvas, true);
    this.camera = camera;
  }

  /** Heading the camera looks toward on the XZ plane (engine yaw). */
  get yaw(): number {
    return arcAlphaToYaw(this.camera.alpha);
  }

  /** Snap the target immediately (e.g. on spawn/teleport). */
  snapTo(position: Readonly<Vec3>): void {
    this.desiredTarget.set(position.x, position.y + this.targetHeight, position.z);
    this.camera.target.copyFrom(this.desiredTarget);
  }

  /** Move the look-at target toward `position`, frame-rate independent. */
  follow(position: Readonly<Vec3>, frameSeconds: number): void {
    this.desiredTarget.set(position.x, position.y + this.targetHeight, position.z);
    const t = this.followSharpness > 0 ? 1 - Math.exp(-this.followSharpness * frameSeconds) : 1;
    Vector3.LerpToRef(this.camera.target, this.desiredTarget, t, this.camera.target);
  }

  dispose(): void {
    this.camera.dispose();
  }
}
