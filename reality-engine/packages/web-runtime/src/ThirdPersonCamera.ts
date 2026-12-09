import { ArcRotateCamera, Vector3, type Scene } from './babylon.js';
import type { Vec3 } from '@reality/engine-core';
import { arcAlphaToYaw, arcOffset, clampBetaAboveGround, groundRayDistance, nextCameraRadius, yawToArcAlpha } from './cameraMath.js';

/** Pitch (beta) at which the camera is level with its target; beyond it the player looks up. */
const LEVEL_BETA = Math.PI / 2;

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
  /** Terrain height, so the camera never dips below the ground. */
  groundHeight?: (x: number, z: number) => number;
  /** Minimum camera height above the ground in meters. */
  groundClearance?: number;
  /**
   * First obstacle (e.g. a house) along the ray from the look-at target toward
   * the camera, in meters, or null. The camera then moves in front of it.
   */
  obstacleDistance?: (origin: Readonly<Vec3>, direction: Readonly<Vec3>, maxDistance: number) => number | null;
  /**
   * Largest pitch (beta, radians from straight above). Above π/2 the camera
   * dips below its target to look up at the sky; with `groundHeight` set it
   * then moves closer to the player instead of into the ground. Default 1.85.
   */
  maxBeta?: number;
}

/** Orbit camera that follows a position. Mouse/touch drag rotates, wheel/pinch zooms. */
export class ThirdPersonCamera {
  readonly camera: ArcRotateCamera;
  private readonly targetHeight: number;
  private readonly followSharpness: number;
  private readonly desiredTarget = new Vector3();
  private readonly groundHeight: ((x: number, z: number) => number) | undefined;
  private readonly groundClearance: number;
  /** Pitch the user chose; the applied pitch may be lower to clear terrain. */
  private preferredBeta: number;
  private appliedBeta: number;
  private readonly obstacleDistance: ThirdPersonCameraOptions['obstacleDistance'];
  /** Zoom distance the user chose; the applied radius may be shorter in front of obstacles. */
  private preferredRadius: number;
  private appliedRadius: number;
  private readonly minDistance: number;

  constructor(scene: Scene, canvas: HTMLCanvasElement, options: ThirdPersonCameraOptions = {}) {
    this.targetHeight = options.targetHeight ?? 1.4;
    this.followSharpness = options.followSharpness ?? 14;
    this.groundHeight = options.groundHeight;
    this.groundClearance = options.groundClearance ?? 0.6;
    const camera = new ArcRotateCamera(
      'third-person-camera',
      yawToArcAlpha(options.initialYaw ?? 0),
      1.15,
      options.distance ?? 9,
      new Vector3(0, this.targetHeight, 0),
      scene,
    );
    this.minDistance = options.minDistance ?? 3;
    this.obstacleDistance = options.obstacleDistance;
    // With obstacles the camera may come closer than the zoom limit; the zoom
    // limit is then enforced on the preferred radius instead.
    camera.lowerRadiusLimit = this.obstacleDistance || this.groundHeight ? 0.5 : this.minDistance;
    camera.upperRadiusLimit = options.maxDistance ?? 24;
    camera.lowerBetaLimit = 0.25;
    // Below the target's level only with ground information (the camera then closes in).
    camera.upperBetaLimit = this.groundHeight ? (options.maxBeta ?? 1.85) : 1.48;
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
    this.preferredBeta = camera.beta;
    this.appliedBeta = camera.beta;
    this.preferredRadius = camera.radius;
    this.appliedRadius = camera.radius;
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
    this.keepAboveGround();
    this.keepViewClear(frameSeconds);
  }

  /** Move in front of obstacles between the target and the camera; ease back out once clear. */
  private keepViewClear(frameSeconds: number): void {
    if (!this.obstacleDistance && !this.groundHeight) return;
    const camera = this.camera;
    if (Math.abs(camera.radius - this.appliedRadius) > 1e-9) {
      // User zoom (wheel / pinch).
      this.preferredRadius = Math.min(camera.upperRadiusLimit ?? Infinity, Math.max(this.minDistance, camera.radius));
    }
    const direction = arcOffset(camera.alpha, camera.beta, 1);
    let hit = this.obstacleDistance?.(camera.target, direction, this.preferredRadius) ?? null;
    if (this.groundHeight && camera.beta > LEVEL_BETA) {
      // Looking up: the ground, not the pitch, limits the camera.
      const ground = groundRayDistance(camera.target, direction, this.preferredRadius, this.groundHeight, this.groundClearance * 0.5);
      if (ground !== null) hit = hit === null ? ground : Math.min(hit, ground);
    }
    const radius = nextCameraRadius(this.appliedRadius, this.preferredRadius, hit, frameSeconds);
    camera.radius = radius;
    this.appliedRadius = radius;
  }

  /**
   * Raise the camera over terrain between it and the player. The user's own
   * pitch is remembered and restored once the terrain allows it again.
   */
  private keepAboveGround(): void {
    const camera = this.camera;
    if (Math.abs(camera.beta - this.appliedBeta) > 1e-9) this.preferredBeta = camera.beta; // user input
    if (!this.groundHeight || this.preferredBeta > LEVEL_BETA) {
      // Looking up from below the target: `keepViewClear` pulls the camera in instead.
      camera.beta = this.preferredBeta;
      this.appliedBeta = camera.beta;
      return;
    }
    const beta = clampBetaAboveGround(
      camera.target,
      camera.alpha,
      this.preferredBeta,
      camera.radius,
      this.groundHeight,
      this.groundClearance,
      camera.lowerBetaLimit ?? 0.01,
    );
    camera.beta = beta;
    this.appliedBeta = beta;
  }

  dispose(): void {
    this.camera.dispose();
  }
}
