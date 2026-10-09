"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  Bone,
  Group,
  LoopRepeat,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { disposeScene, MODEL_BASE_PATH, MODEL_ASSET_VERSION } from "./planet-asset";
import { GAIT_DISTANCE, type MotionState } from "./motion";
import { makeSeamlessRun } from "./run-cycle";
import { BagSuspension } from "./bag-suspension";
import { CourierGreeting } from "./courier-greeting";
import { optimizeRigidBag } from "./scene-optimization";

const DRACO_DECODER_PATH = "/draco/";
const MODEL_SCALE = 0.76 / 1.7;

function makeIdle(scene: Object3D): AnimationClip {
  const tracks: (NumberKeyframeTrack | QuaternionKeyframeTrack | VectorKeyframeTrack)[] = [];
  const breath = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 9e-3);

  scene.traverse((node) => {
    if (node instanceof Mesh && node.morphTargetInfluences?.length) {
      const zeros = new Array(node.morphTargetInfluences.length).fill(0);
      tracks.push(new NumberKeyframeTrack(`${node.name}.morphTargetInfluences`, [0, 3], [...zeros, ...zeros]));
    }
    if (!(node instanceof Bone)) return;
    const q = node.quaternion.clone();
    const middle = q.clone();
    if (node.name === "Spine02" || node.name === "neck") middle.multiply(breath);
    tracks.push(
      new QuaternionKeyframeTrack(
        `${node.name}.quaternion`,
        [0, 1.5, 3],
        [...q.toArray(), ...middle.toArray(), ...q.toArray()],
      ),
    );
    const p = node.position.clone();
    const inhale = p.clone();
    if (node.name === "Hips") inhale.y += 4e-3;
    tracks.push(
      new VectorKeyframeTrack(
        `${node.name}.position`,
        [0, 1.5, 3],
        [...p.toArray(), ...inhale.toArray(), ...p.toArray()],
      ),
    );
    tracks.push(
      new VectorKeyframeTrack(`${node.name}.scale`, [0, 3], [...node.scale.toArray(), ...node.scale.toArray()]),
    );
  });

  return new AnimationClip("Courier_Idle", 3, tracks);
}

interface CourierAsset {
  scene: Object3D;
  mixer: AnimationMixer;
  idle: AnimationAction;
  run: AnimationAction;
  duration: number;
  bag: BagSuspension;
  greeting: CourierGreeting;
}

export interface CourierProps {
  motion: React.RefObject<MotionState>;
  paused: boolean;
  reduced: boolean;
  onReady?: (ready: boolean) => void;
}

export function Courier({ motion, paused, reduced, onReady }: CourierProps) {
  const facing = useRef<Group>(null!);
  const lean = useRef<Group>(null!);
  const greetingTurn = useRef(false);
  const turnVelocity = useRef(0);
  const [asset, setAsset] = useState<CourierAsset | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const draco = new DRACOLoader()
      .setDecoderPath(DRACO_DECODER_PATH)
      .setDecoderConfig({ type: "wasm" })
      .setWorkerLimit(1);
    const loader = new GLTFLoader().setDRACOLoader(draco);
    let cancelled = false;
    let owned: CourierAsset | undefined;

    onReady?.(false);

    fetch(`${MODEL_BASE_PATH}courier.glb?v=${MODEL_ASSET_VERSION}`, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Courier could not load (${response.status})`);
        const data = await response.arrayBuffer();
        if (cancelled) return;
        const gltf = await loader.parseAsync(data, MODEL_BASE_PATH);
        if (cancelled) {
          disposeScene(gltf.scene);
          return;
        }

        optimizeRigidBag(gltf.scene);
        gltf.scene.traverse((node) => {
          if (!(node instanceof Mesh)) return;
          node.morphTargetInfluences?.fill(0);
          if (node instanceof SkinnedMesh) node.frustumCulled = false;
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) {
            if (material instanceof MeshStandardMaterial) {
              material.metalness = 0;
              material.roughness = 0.9;
              material.roughnessMap = null;
              material.normalScale.setScalar(0.25);
              if (material.map) material.map.anisotropy = 8;
            }
          }
        });

        const clips = gltf.animations.filter((animation) => animation.duration > 0.3);
        if (!clips.length) {
          disposeScene(gltf.scene);
          throw new Error("The courier run animation is missing.");
        }
        const clip = new AnimationClip(
          "Courier_Run_Source",
          -1,
          clips.flatMap((animation) => animation.tracks),
        );
        const mixer = new AnimationMixer(gltf.scene);
        const bag = new BagSuspension(gltf.scene);
        const greeting = new CourierGreeting(gltf.scene);
        const idle = mixer.clipAction(makeIdle(gltf.scene)).play();
        const seamless = makeSeamlessRun(clip);
        const run = mixer.clipAction(seamless).setLoop(LoopRepeat, Infinity).play();
        run.zeroSlopeAtStart = false;
        run.zeroSlopeAtEnd = false;
        run.setEffectiveTimeScale(0);
        run.setEffectiveWeight(0);
        mixer.update(0);

        owned = { scene: gltf.scene, mixer, idle, run, duration: seamless.duration, bag, greeting };
        setAsset(owned);
        onReady?.(true);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason : new Error(String(reason)));
      })
      .finally(() => {
        if (!cancelled) draco.dispose();
      });

    return () => {
      cancelled = true;
      abort.abort();
      draco.dispose();
      if (owned) {
        owned.mixer.stopAllAction();
        owned.mixer.uncacheRoot(owned.scene);
        disposeScene(owned.scene);
      }
    };
  }, [onReady]);

  useFrame((_, delta) => {
    if (!asset) return;
    const dt = Math.min(delta, 0.05);
    const m = motion.current;
    if (!paused) greetingTurn.current = false;
    else if (m.activity < 0.06) greetingTurn.current = true;

    const desired = paused
      ? greetingTurn.current
        ? m.cameraHeading ?? 0
        : facing.current.rotation.y
      : (m.heading ?? 0) + Math.PI / 2;
    const turn = Math.atan2(
      Math.sin(desired - facing.current.rotation.y),
      Math.cos(desired - facing.current.rotation.y),
    );

    if (paused) {
      const acceleration = MathUtils.clamp(18 * turn - 8.5 * turnVelocity.current, -5.5, 5.5);
      turnVelocity.current = MathUtils.clamp(turnVelocity.current + acceleration * dt, -2.2, 2.2);
      if (Math.abs(turn) < 3e-3 && Math.abs(turnVelocity.current) < 0.025) turnVelocity.current = 0;
      facing.current.rotation.y += turnVelocity.current * dt;
    } else {
      const rotation = turn * (1 - Math.exp(-12 * dt));
      facing.current.rotation.y += rotation;
      turnVelocity.current = rotation / dt;
    }

    const turning =
      paused && greetingTurn.current && !reduced
        ? MathUtils.smoothstep(Math.abs(turnVelocity.current), 0.08, 1.2)
        : 0;
    asset.greeting.step(
      dt,
      paused && greetingTurn.current && Math.abs(turn) < 0.055 && Math.abs(turnVelocity.current) < 0.13,
      reduced,
    );
    lean.current.rotation.x = MathUtils.damp(
      lean.current.rotation.x,
      Math.min(Math.abs(m.characterVelocity) * 0.065, 0.09) * (reduced ? 0.35 : 1),
      9,
      dt,
    );

    const activity = Math.max(m.activity, turning * 0.3) * (1 - asset.greeting.weight);
    asset.run.setEffectiveWeight(activity);
    asset.idle.setEffectiveWeight(1 - activity);
    asset.idle.paused = reduced;
    const playback = Math.max((Math.abs(m.characterVelocity) * 2.25) / GAIT_DISTANCE * asset.duration, turning * 0.72);
    asset.run.setEffectiveTimeScale(MathUtils.damp(asset.run.timeScale, playback, 10, dt));

    asset.greeting.restore();
    asset.bag.restore();
    asset.mixer.update(dt);
    asset.scene.updateWorldMatrix(true, true);
    asset.greeting.apply(reduced);
    asset.bag.update(dt, activity, m.phase, turnVelocity.current, reduced, lean.current.rotation.x);
  });

  if (error) throw error;

  return (
    <group ref={facing} rotation={[0, Math.PI / 2, 0]}>
      <group ref={lean}>
        <group scale={MODEL_SCALE}>{asset && <primitive object={asset.scene} dispose={null} />}</group>
      </group>
    </group>
  );
}
