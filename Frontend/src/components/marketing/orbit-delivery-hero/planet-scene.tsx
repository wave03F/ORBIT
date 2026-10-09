"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ACESFilmicToneMapping, MathUtils, Quaternion, Vector3 } from "three";
import {
  createGlobeMotion,
  createSurfaceMotion,
  stepGlobeMotion,
  stepSurface,
  surfaceRadius,
  type MotionState,
} from "./motion";
import { usePlanetAsset } from "./planet-asset";
import { Courier } from "./courier";
import { AdaptiveResolution } from "./adaptive-resolution";
import { chooseRenderQuality } from "./render-quality";

const UP = new Vector3(0, 1, 0);

function ResponsiveCamera() {
  const { size, camera } = useThree();
  useEffect(() => {
    if (!("isOrthographicCamera" in camera) || !camera.isOrthographicCamera) return;
    camera.zoom = size.width / (size.width < 700 ? 5.65 : 5.25);
    camera.updateProjectionMatrix();
  }, [size.width, size.height, camera]);
  return null;
}

interface WorldProps {
  motion: React.RefObject<MotionState>;
  auto: boolean;
  reduced: boolean;
  onReady?: (ready: boolean) => void;
}

function World({ motion, auto, reduced, onReady }: WorldProps) {
  const planet = useRef<import("three").Group>(null!);
  const runner = useRef<import("three").Group>(null!);
  const asset = usePlanetAsset();
  const [courierReady, setCourierReady] = useState(false);

  useEffect(() => {
    onReady?.(!!asset && courierReady);
  }, [asset, courierReady, onReady]);

  const radius = useRef(2.2);
  const surface = useRef(createSurfaceMotion());
  const globe = useMemo(() => createGlobeMotion(), []);
  const frame = useMemo(
    () => ({
      screenUp: new Vector3(),
      localVelocity: new Vector3(),
      cameraFront: new Vector3(),
      inverseRunner: new Quaternion(),
    }),
    [],
  );
  const size = useThree((state) => state.size);
  const small = size.width < 700;
  const zoom = size.width / (small ? 5.65 : 5.25);
  const centerY = (size.height / zoom) * (small ? 0.08 : 0.19) - 2.17;

  useFrame(({ camera }, delta) => {
    if (!asset || !courierReady) return;
    const m = motion.current;
    const elapsed = Math.min(delta, 0.05);
    const count = Math.ceil(elapsed / (1 / 120));
    frame.screenUp.copy(UP).applyQuaternion(camera.quaternion);

    for (let i = 0; i < count; i++) {
      const dt = elapsed / count;
      stepGlobeMotion(globe, m, dt, auto, reduced);
      stepSurface(surface.current, m, globe.orientation, frame.screenUp, dt, reduced, !auto);
    }

    planet.current.quaternion.copy(globe.orientation);
    const s = surface.current;
    const r = surfaceRadius(asset.surface, s.current.x, s.current.y, s.current.z) * 2.25;
    radius.current = MathUtils.damp(radius.current, r + 8e-3, 25, elapsed);
    runner.current.position.copy(s.worldNormal).multiplyScalar(radius.current);
    runner.current.quaternion.setFromUnitVectors(UP, s.worldNormal);
    frame.inverseRunner.copy(runner.current.quaternion).invert();
    frame.cameraFront.set(0, 0, 1).applyQuaternion(camera.quaternion).applyQuaternion(frame.inverseRunner);
    m.cameraHeading = Math.atan2(frame.cameraFront.x, frame.cameraFront.z);
    if (s.velocity.lengthSq() > 1e-4) {
      frame.localVelocity.copy(s.worldVelocity).applyQuaternion(frame.inverseRunner);
      m.heading = Math.atan2(-frame.localVelocity.z, frame.localVelocity.x);
    }
  }, -1);

  return (
    <group position={[0, centerY, 0]}>
      <group ref={planet} scale={2.25}>
        {asset && <primitive object={asset.scene} dispose={null} />}
      </group>
      <group ref={runner} visible={!!asset && courierReady}>
        <Courier motion={motion} paused={!auto} reduced={reduced} onReady={setCourierReady} />
      </group>
    </group>
  );
}

export interface PlanetSceneProps {
  motion: React.RefObject<MotionState>;
  active: boolean;
  auto: boolean;
  reduced: boolean;
  onReady?: (ready: boolean) => void;
}

export default function PlanetScene(props: PlanetSceneProps) {
  const lowPower = chooseRenderQuality() === "low";

  return (
    <Canvas
      orthographic
      camera={{ position: [0, 0, 9], zoom: 150, near: 0.1, far: 30 }}
      dpr={lowPower ? [1, 1.25] : [1, 2]}
      frameloop={props.active ? "always" : "never"}
      gl={{
        antialias: true,
        alpha: true,
        powerPreference: lowPower ? "low-power" : "high-performance",
        toneMapping: ACESFilmicToneMapping,
        toneMappingExposure: 1.0,
      }}
    >
      <ResponsiveCamera />
      <AdaptiveResolution active={props.active} />
      <ambientLight intensity={0.55} />
      <hemisphereLight args={["#eef0ff", "#5c6bc0", 0.8]} />
      <directionalLight position={[-3, 5, 5]} intensity={1.5} color="#fff4e0" />
      <directionalLight position={[3, 2, -2]} intensity={1.0} color="#c7d2f5" />
      <World {...props} />
    </Canvas>
  );
}
