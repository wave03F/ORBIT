import { Bone, Euler, MathUtils, Matrix4, Object3D, Quaternion, Vector3 } from "three";

/**
 * Spring-physics suspension for a courier's bag bone: tilts and sways the
 * bag in response to the scene's world-space acceleration, independent of
 * the character's skeletal animation.
 */
export class BagSuspension {
  private readonly bone: Bone;

  private readonly restOrientation = new Quaternion();
  private readonly animatedOrientation = new Quaternion();
  private readonly animatedPosition = new Vector3();
  private readonly localAnchor = new Vector3();
  private readonly gravityTilt = new Quaternion();
  private readonly pelvisYaw = new Quaternion();
  private readonly inverseRest = new Quaternion();
  private readonly xAxis = new Vector3(1, 0, 0);
  private readonly hangingOrientation = new Quaternion();
  private readonly sceneOrientation = new Quaternion();
  private readonly parentOrientation = new Quaternion();
  private readonly swing = new Quaternion();
  private readonly angles = new Euler();
  private readonly inverseScene = new Matrix4();
  private readonly anchor = new Vector3();
  private readonly previousAnchor = new Vector3();
  private readonly velocity = new Vector3();
  private readonly previousVelocity = new Vector3();
  private readonly acceleration = new Vector3();

  private initialized = false;
  private applied = false;
  private pitch = 0;
  private roll = 8e-3;
  private pitchVelocity = 0;
  private rollVelocity = 0;

  constructor(private readonly scene: Object3D) {
    const bone = scene.getObjectByName("CourierBag");
    if (!(bone instanceof Bone)) throw new Error("Courier bag attachment is missing.");
    this.bone = bone;

    scene.updateWorldMatrix(true, true);
    scene.getWorldQuaternion(this.sceneOrientation);
    bone.getWorldQuaternion(this.restOrientation);
    this.restOrientation.premultiply(this.sceneOrientation.clone().invert());
    this.inverseRest.copy(this.restOrientation).invert();
  }

  restore(): void {
    if (!this.applied) return;
    this.bone.position.copy(this.animatedPosition);
    this.bone.quaternion.copy(this.animatedOrientation);
    this.applied = false;
  }

  update(
    dt: number,
    activity: number,
    _phase: number,
    turnRate: number,
    reduced: boolean,
    bodyLean = 0,
  ): void {
    if (dt <= 0 || !this.bone.parent) return;
    this.animatedPosition.copy(this.bone.position);
    this.animatedOrientation.copy(this.bone.quaternion);
    this.inverseScene.copy(this.scene.matrixWorld).invert();
    this.bone.getWorldPosition(this.anchor).applyMatrix4(this.inverseScene);

    if (!this.initialized) {
      this.previousAnchor.copy(this.anchor);
      this.initialized = true;
    }

    this.velocity.copy(this.anchor).sub(this.previousAnchor).divideScalar(dt);
    this.acceleration.copy(this.velocity).sub(this.previousVelocity).divideScalar(dt);
    this.previousVelocity.lerp(this.velocity, 1 - Math.exp(-14 * dt));
    this.previousAnchor.copy(this.anchor);

    const gravity = Math.max(4, 9.81 + this.acceleration.y);
    const targetPitch = reduced
      ? 0
      : MathUtils.clamp(Math.atan2(this.acceleration.z, gravity), -0.1, 0.1);
    const targetRoll = reduced
      ? 0
      : MathUtils.clamp(
          Math.atan2(-this.acceleration.x, gravity) + Math.abs(turnRate) * 1e-3,
          -0.012,
          0.045,
        );

    const steps = Math.ceil(dt / (1 / 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pitchVelocity += ((targetPitch - this.pitch) * 72 - this.pitchVelocity * 11) * h;
      this.rollVelocity += ((targetRoll - this.roll) * 64 - this.rollVelocity * 10) * h;
      this.pitch = MathUtils.clamp(this.pitch + this.pitchVelocity * h, -0.12, 0.12);
      this.roll = MathUtils.clamp(this.roll + this.rollVelocity * h, -0.012, 0.05);
    }

    this.scene.getWorldQuaternion(this.sceneOrientation);
    this.bone
      .getWorldQuaternion(this.pelvisYaw)
      .premultiply(this.parentOrientation.copy(this.sceneOrientation).invert())
      .multiply(this.inverseRest);
    this.pelvisYaw.set(0, this.pelvisYaw.y, 0, this.pelvisYaw.w).normalize();
    this.bone.parent.getWorldQuaternion(this.parentOrientation).invert();
    this.swing.setFromEuler(this.angles.set(this.pitch, 0, this.roll));
    this.gravityTilt.setFromAxisAngle(this.xAxis, -bodyLean);
    this.hangingOrientation
      .copy(this.parentOrientation)
      .multiply(this.sceneOrientation)
      .multiply(this.gravityTilt)
      .multiply(this.pelvisYaw)
      .multiply(this.swing)
      .multiply(this.restOrientation);
    this.bone.quaternion
      .copy(this.animatedOrientation)
      .slerp(this.hangingOrientation, 1 - activity * 0.3);

    this.localAnchor.copy(this.anchor).addScaledVector(this.xAxis, -9e-3 * (1 - activity * 0.5));
    this.localAnchor.y -= 0.027;
    this.localAnchor.applyMatrix4(this.scene.matrixWorld);
    this.bone.parent.worldToLocal(this.localAnchor);
    this.bone.position.copy(this.localAnchor);
    this.bone.updateWorldMatrix(false, true);
    this.applied = true;
  }
}
