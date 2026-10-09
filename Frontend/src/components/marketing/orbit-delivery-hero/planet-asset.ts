"use client";

import { useEffect, useState } from "react";
import {
  FrontSide,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SkinnedMesh,
  Texture,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";

/**
 * Self-hosted asset base. Every model/texture this component needs is
 * fetched from this app's own `/public` directory — no third-party
 * repository or CDN serves the 3D content. See `public/models/README.md`
 * for the files this expects.
 */
export const MODEL_BASE_PATH = "/models/";

/**
 * Cache-busting version appended to model fetches. Bump this whenever the
 * `.glb` assets change (e.g. the WebP→PNG texture conversion) so browsers
 * don't serve a stale cached copy.
 */
export const MODEL_ASSET_VERSION = "2-png";

/**
 * The DRACO decoder is self-hosted under `/public/draco/` (copied from the
 * three.js package) so the 3D content never depends on a third-party CDN and
 * no CSP exception for gstatic.com is required.
 */
const DRACO_DECODER_PATH = "/draco/";

export interface SurfaceMap {
  width: number;
  height: number;
  radii: number[];
}

export interface PlanetAsset {
  scene: Object3D;
  surface: SurfaceMap;
}

export function disposeScene(scene: Object3D): void {
  const textures = new Set<Texture>();
  const materials = new Set<MeshStandardMaterial>();
  const geometries = new Set<Mesh["geometry"]>();
  const skeletons = new Set<SkinnedMesh["skeleton"]>();

  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    if (node instanceof SkinnedMesh) skeletons.add(node.skeleton);
    const nodeMaterials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of nodeMaterials) {
      if (material instanceof MeshStandardMaterial) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value instanceof Texture) textures.add(value);
        }
      }
    }
  });

  geometries.forEach((geometry) => geometry.dispose());
  skeletons.forEach((skeleton) => skeleton.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => {
    texture.dispose();
    if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) {
      texture.image.close();
    }
  });
}

function createLoader(): { loader: GLTFLoader; draco: DRACOLoader } {
  const draco = new DRACOLoader()
    .setDecoderPath(DRACO_DECODER_PATH)
    .setDecoderConfig({ type: "wasm" })
    .setWorkerLimit(2);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  return { loader, draco };
}

async function fetchChecked(path: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(path, { signal });
  if (!response.ok) {
    throw new Error(`Asset request to "${path}" failed with status ${response.status}`);
  }
  return response;
}

/**
 * Loads the planet mesh (`whimsical-world.glb`) and its surface
 * displacement map (`surface.json`) from the local asset base. Returns
 * `null` while loading and throws (to be caught by an error boundary) on
 * failure.
 */
export function usePlanetAsset(onReady?: (ready: boolean) => void): PlanetAsset | null {
  const [asset, setAsset] = useState<PlanetAsset | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const { loader, draco } = createLoader();
    let disposed = false;
    let scene: Object3D | undefined;

    onReady?.(false);

    Promise.all([
      fetchChecked(`${MODEL_BASE_PATH}whimsical-world.glb?v=${MODEL_ASSET_VERSION}`, abort.signal).then((r) => r.arrayBuffer()),
      fetchChecked(`${MODEL_BASE_PATH}surface.json`, abort.signal).then((r) => r.json() as Promise<SurfaceMap>),
    ])
      .then(async ([buffer, surface]) => {
        if (disposed) return;
        const gltf = await loader.parseAsync(buffer, MODEL_BASE_PATH);
        scene = gltf.scene;
        if (disposed) {
          disposeScene(scene);
          return;
        }
        scene.traverse((node) => {
          node.updateMatrix();
          node.matrixAutoUpdate = false;
          if (!(node instanceof Mesh)) return;
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) {
            if (material instanceof MeshStandardMaterial) {
              material.side = FrontSide;
              material.metalness = 0;
              material.roughness = 0.86;
              material.normalScale.setScalar(0.65);
              if (material.map) material.map.anisotropy = 4;
            }
          }
        });
        setAsset({ scene, surface });
        onReady?.(true);
      })
      .catch((reason: unknown) => {
        if (!disposed) {
          setError(reason instanceof Error ? reason : new Error(String(reason)));
        }
      })
      .finally(() => {
        if (!disposed) draco.dispose();
      });

    return () => {
      disposed = true;
      abort.abort();
      draco.dispose();
      if (scene) disposeScene(scene);
    };
  }, [onReady]);

  if (error) throw error;
  return asset;
}
