import { Bone, MathUtils, Object3D, Quaternion, Vector3 } from "three";

const UP = new Vector3(0, 1, 0);

interface GreetingJoint {
  bone: Bone;
  rest: Quaternion;
  direction: Vector3;
  palm: Vector3;
  animated: Quaternion;
}

/**
 * Procedural IK-style wave animation for the courier's right arm, blended
 * in while the scene is paused (and the courier is otherwise idle) to
 * greet the viewer.
 */
export class CourierGreeting {
  private readonly joints: GreetingJoint[];
  private readonly restBendNormal = new Vector3();

  private readonly sceneRotation = new Quaternion();
  private readonly inverseParent = new Quaternion();
  private readonly aim = new Quaternion();
  private readonly twist = new Quaternion();
  private readonly target = new Quaternion();
  private readonly direction = new Vector3();
  private readonly palm = new Vector3();
  private readonly wantedPalm = new Vector3();
  private readonly cross = new Vector3();
  private readonly bendNormal = new Vector3();
  private readonly upperDirection = new Vector3(-0.55, -0.65, 0.52).normalize();
  private readonly forearmDirection = new Vector3();

  private phase = 0;
  private applied = false;
  weight = 0;

  constructor(private readonly scene: Object3D) {
    scene.updateWorldMatrix(true, true);
    const inverseScene = scene.getWorldQuaternion(new Quaternion()).invert();
    this.joints = ["RightArm", "RightForeArm", "RightHand"].map((name) => {
      const bone = scene.getObjectByName(name);
      if (!(bone instanceof Bone)) throw new Error(`Greeting joint ${name} is missing.`);
      const rest = bone.getWorldQuaternion(new Quaternion()).premultiply(inverseScene);
      const direction = UP.clone().applyQuaternion(rest).normalize();
      const palm = new Vector3(1, 0, 0).addScaledVector(direction, -direction.x).normalize();
      return { bone, rest, direction, palm, animated: bone.quaternion.clone() };
    });
    this.restBendNormal
      .crossVectors(this.joints[0].direction, this.joints[1].direction)
      .normalize();
  }

  restore(): void {
    if (!this.applied) return;
    for (const joint of this.joints) joint.bone.quaternion.copy(joint.animated);
    this.applied = false;
  }

  step(dt: number, ready: boolean, reduced: boolean): void {
    this.weight = MathUtils.damp(this.weight, ready ? 1 : 0, ready ? 4 : 9, dt);
    if (this.weight < 1e-4) {
      this.weight = 0;
      this.phase = 0;
    }
    if (ready && this.weight > 0.85 && !reduced) this.phase += dt * Math.PI * 2 * 0.9;
  }

  apply(reduced: boolean): void {
    if (this.weight === 0) return;
    this.scene.getWorldQuaternion(this.sceneRotation);
    const wave = Math.sin(this.phase) * (reduced ? 0 : 0.12) * MathUtils.smoothstep(this.weight, 0.85, 0.99);
    this.forearmDirection.set(-0.08 + wave * 0.35, 0.94, 0.33).normalize();
    this.bendNormal.crossVectors(this.upperDirection, this.forearmDirection).normalize();

    this.joints.forEach((joint, index) => {
      joint.animated.copy(joint.bone.quaternion);
      if (index === 0) this.direction.copy(this.upperDirection);
      else if (index === 1) this.direction.copy(this.forearmDirection);
      else this.direction.set(-0.06 + wave, 0.97, 0.22);
      this.direction.normalize();

      this.aim.setFromUnitVectors(joint.direction, this.direction);
      this.target.copy(this.aim).multiply(joint.rest);
      this.palm
        .copy(this.restBendNormal)
        .addScaledVector(joint.direction, -this.restBendNormal.dot(joint.direction))
        .normalize()
        .applyQuaternion(this.aim);
      this.wantedPalm
        .copy(this.bendNormal)
        .addScaledVector(this.direction, -this.bendNormal.dot(this.direction))
        .normalize();
      const angle = Math.atan2(
        this.direction.dot(this.cross.crossVectors(this.palm, this.wantedPalm)),
        this.palm.dot(this.wantedPalm),
      );
      this.twist.setFromAxisAngle(this.direction, angle);
      this.target.premultiply(this.twist);

      if (!joint.bone.parent) return;
      joint.bone.parent.getWorldQuaternion(this.inverseParent).invert();
      this.target.premultiply(this.sceneRotation).premultiply(this.inverseParent);
      joint.bone.quaternion.slerp(this.target, this.weight);
      joint.bone.updateWorldMatrix(false, true);
    });

    this.applied = true;
  }
}
