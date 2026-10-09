import { Euler, MathUtils, Quaternion, Vector3 } from "three";

/**
 * Shared spring-damper motion state for the globe (planet rotation + pitch)
 * and the courier character (walk/run blending, facing direction).
 *
 * Ported from the original single-file distribution with no behavioral
 * changes; split into named modules for readability and type-checking.
 */
export interface MotionState {
  planetAngle: number;
  planetVelocity: number;
  dragTarget: number;
  characterTarget: number;
  characterAngle: number;
  characterVelocity: number;
  phase: number;
  activity: number;
  direction: number;
  time: number;
  dragging: boolean;
  lastInteraction: number;
  pitchAngle: number;
  pitchVelocity: number;
  pitchTarget: number;
  heading?: number;
  cameraHeading?: number;
}

export const GAIT_DISTANCE = 0.44;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function damp(value: number, target: number, lambda: number, dt: number): number {
  return value + (target - value) * (1 - Math.exp(-lambda * dt));
}

export function smoothstep(value: number, min: number, max: number): number {
  const t = clamp((value - min) / (max - min), 0, 1);
  return t * t * (3 - 2 * t);
}

export function createMotion(): MotionState {
  return {
    planetAngle: 0,
    planetVelocity: 0,
    dragTarget: 0,
    characterTarget: 0,
    characterAngle: 0,
    characterVelocity: 0,
    phase: 0,
    activity: 0,
    direction: 1,
    time: 0,
    dragging: false,
    lastInteraction: 0,
    pitchAngle: 0,
    pitchVelocity: 0,
    pitchTarget: 0,
  };
}

export function stepPlanet(
  m: MotionState,
  dt: number,
  auto: boolean,
  reduced: boolean,
  autoRoll = -0.032,
): void {
  m.time += dt;
  if (!auto) {
    m.dragging = false;
    m.planetVelocity = m.pitchVelocity = 0;
    m.dragTarget = m.planetAngle;
    m.pitchTarget = m.pitchAngle;
    return;
  }
  if (m.dragging) {
    const acceleration = 90 * (m.dragTarget - m.planetAngle) - 18 * m.planetVelocity;
    m.planetVelocity += acceleration * dt;
  } else {
    const desired = auto && !reduced && m.time - m.lastInteraction > 3.5 ? autoRoll : 0;
    m.planetVelocity = damp(m.planetVelocity, desired, reduced ? 12 : 5, dt);
  }
  m.planetVelocity = clamp(m.planetVelocity, -1.15, 1.15);
  m.planetAngle += m.planetVelocity * dt;
}

export function stepRunner(m: MotionState, dt: number, screenTopLocal: number, reduced: boolean): void {
  m.characterTarget +=
    Math.atan2(Math.sin(screenTopLocal - m.characterTarget), Math.cos(screenTopLocal - m.characterTarget));
  const error = m.characterTarget - m.characterAngle;
  const stiffness = reduced ? 110 : 48;
  const damping = reduced ? 21 : 11;
  m.characterVelocity += (stiffness * error - damping * m.characterVelocity) * dt;
  m.characterAngle += m.characterVelocity * dt;
  const speed = Math.abs(m.characterVelocity);
  m.activity = damp(m.activity, smoothstep(speed, 4e-3, 0.022), 9, dt);
  if (speed > 0.025) m.direction = Math.sign(m.characterVelocity);
  m.phase += ((speed * 2.25) / GAIT_DISTANCE) * Math.PI * 2 * dt;
}

export interface GlobeMotion {
  delta: Quaternion;
  orientation: Quaternion;
  angular: Vector3;
  route: number;
}

export function createGlobeMotion(): GlobeMotion {
  return {
    delta: new Quaternion(),
    orientation: new Quaternion().setFromEuler(new Euler(0.1, 0.5, 0)),
    angular: new Vector3(),
    route: 0,
  };
}

export function stepGlobeMotion(
  globe: GlobeMotion,
  m: MotionState,
  dt: number,
  auto: boolean,
  reduced: boolean,
): void {
  const roaming = auto && !reduced && !m.dragging && m.time - m.lastInteraction > 3.5;
  if (roaming) globe.route += 0.24 * dt;
  stepPlanet(m, dt, auto, reduced, -0.24 * Math.cos(globe.route));
  if (!auto) {
    globe.angular.set(0, 0, 0);
    return;
  }
  if (m.dragging) {
    m.pitchVelocity += (70 * (m.pitchTarget - m.pitchAngle) - 17 * m.pitchVelocity) * dt;
  } else {
    m.pitchVelocity = MathUtils.damp(
      m.pitchVelocity,
      roaming ? 0.24 * Math.sin(globe.route) : 0,
      6,
      dt,
    );
  }
  m.pitchVelocity = MathUtils.clamp(m.pitchVelocity, -0.55, 0.55);
  m.pitchAngle += m.pitchVelocity * dt;
  globe.angular.set(m.pitchVelocity, m.planetVelocity * 0.45, -m.planetVelocity);
  const speed = globe.angular.length();
  if (speed > 1e-8) {
    globe.delta.setFromAxisAngle(globe.angular.clone().multiplyScalar(1 / speed), speed * dt);
    globe.orientation.premultiply(globe.delta).normalize();
  }
}

export interface SurfaceMotion {
  current: Vector3;
  target: Vector3;
  velocity: Vector3;
  error: Vector3;
  worldNormal: Vector3;
  worldVelocity: Vector3;
  inverse: Quaternion;
  initialized: boolean;
}

export function createSurfaceMotion(): SurfaceMotion {
  return {
    current: new Vector3(0, 1, 0),
    target: new Vector3(0, 1, 0),
    velocity: new Vector3(),
    error: new Vector3(),
    worldNormal: new Vector3(),
    worldVelocity: new Vector3(),
    inverse: new Quaternion(),
    initialized: false,
  };
}

export function stepSurface(
  s: SurfaceMotion,
  m: MotionState,
  rotation: Quaternion,
  screenUp: Vector3,
  dt: number,
  reduced: boolean,
  paused = false,
): void {
  s.inverse.copy(rotation).invert();
  s.target.copy(screenUp).applyQuaternion(s.inverse).normalize();
  if (!s.initialized) {
    s.current.copy(s.target);
    s.initialized = true;
  }
  if (paused) {
    s.velocity.set(0, 0, 0);
    s.worldVelocity.set(0, 0, 0);
    s.worldNormal.copy(s.current).applyQuaternion(rotation);
    m.characterVelocity = 0;
    m.activity = damp(m.activity, 0, 10, dt);
    return;
  }
  const cosine = clamp(s.current.dot(s.target), -1, 1);
  const angle = Math.acos(cosine);
  s.error.copy(s.target).addScaledVector(s.current, -cosine);
  if (s.error.lengthSq() > 1e-12) s.error.normalize().multiplyScalar(angle);
  const stiffness = reduced ? 110 : 48;
  const damping = reduced ? 21 : 11;
  s.velocity.addScaledVector(s.error, stiffness * dt).multiplyScalar(Math.exp(-damping * dt));
  s.velocity.addScaledVector(s.current, -s.velocity.dot(s.current));
  s.current.addScaledVector(s.velocity, dt).normalize();
  s.velocity.addScaledVector(s.current, -s.velocity.dot(s.current));
  s.worldNormal.copy(s.current).applyQuaternion(rotation);
  s.worldVelocity.copy(s.velocity).applyQuaternion(rotation);
  const speed = s.velocity.length();
  m.characterTarget = Math.atan2(s.target.x, s.target.y);
  m.characterAngle = Math.atan2(s.current.x, s.current.y);
  if (Math.abs(s.worldVelocity.x) > 0.012) m.direction = Math.sign(s.worldVelocity.x);
  m.characterVelocity = speed * m.direction;
  m.activity = damp(m.activity, smoothstep(speed, 4e-3, 0.022), 9, dt);
  m.phase += ((speed * 2.25) / GAIT_DISTANCE) * Math.PI * 2 * dt;
}

export function surfaceRadius(
  surface: { width: number; height: number; radii: number[] },
  x: number,
  y: number,
  z: number,
): number {
  const u = ((((Math.atan2(x, z) / (2 * Math.PI)) % 1) + 1) % 1) * surface.width;
  const v = (Math.acos(Math.max(-1, Math.min(1, y))) / Math.PI) * (surface.height - 1);
  const x0 = Math.floor(u);
  const x1 = (x0 + 1) % surface.width;
  const y0 = Math.floor(v);
  const y1 = Math.min(y0 + 1, surface.height - 1);
  const tx = u - x0;
  const ty = v - y0;
  const a =
    surface.radii[y0 * surface.width + x0] * (1 - tx) + surface.radii[y0 * surface.width + x1] * tx;
  const b =
    surface.radii[y1 * surface.width + x0] * (1 - tx) + surface.radii[y1 * surface.width + x1] * tx;
  return a * (1 - ty) + b * ty;
}
