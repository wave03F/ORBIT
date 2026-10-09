#!/usr/bin/env node
/**
 * ORBIT courier.glb validator.
 *
 * Parses a .glb (GLB container = 12-byte header + JSON chunk + BIN chunk) and
 * checks it against exactly what the ORBIT frontend code requires BEFORE the
 * file is dropped into public/models/. No runtime dependency — the glTF JSON
 * chunk already lists every node, skin, mesh, and animation by name.
 *
 * Verified against the frontend source:
 *   courier-greeting.ts   -> nodes "RightArm" / "RightForeArm" / "RightHand"
 *                            (throws "Greeting joint X is missing" if absent)
 *   bag-suspension.ts     -> node "CourierBag" (throws "Courier bag attachment
 *                            is missing")
 *   courier.tsx (makeIdle)-> nodes "Hips" / "Spine02" / "neck" drive idle
 *                            breathing (soft — animation looks wrong if absent)
 *   courier.tsx           -> at least one animation clip with duration > 0.3s
 *                            (throws "The courier run animation is missing")
 *   scene-optimization.ts -> a mesh/node whose name starts with "Delivery_Bag"
 *
 * Usage:  node validate-courier-glb.mjs [path-to.glb]
 *         (defaults to ./courier.glb next to this script)
 * Exit code 0 = pass, 1 = fail — safe to wire into CI or a pre-commit check.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const HARD_REQUIRED_NODES = ["RightArm", "RightForeArm", "RightHand", "CourierBag"];
const SOFT_NODES = ["Hips", "Spine02", "neck"];
const BAG_MESH_PREFIX = "Delivery_Bag";
const MIN_RUN_DURATION = 0.3;

const GLB_MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK_TYPE = 0x4e4f534a; // "JSON"

function parseGlbJson(buffer) {
  if (buffer.byteLength < 12) throw new Error("File too small to be a GLB.");
  const magic = buffer.readUInt32LE(0);
  if (magic !== GLB_MAGIC) {
    throw new Error("Not a binary glTF (.glb). Re-export as GLB, not GLTF.");
  }
  const version = buffer.readUInt32LE(4);
  if (version !== 2) throw new Error(`Unsupported GLB version ${version}.`);

  let offset = 12;
  while (offset < buffer.byteLength) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkType === JSON_CHUNK_TYPE) {
      const json = buffer.toString("utf8", dataStart, dataStart + chunkLength);
      return JSON.parse(json);
    }
    offset = dataStart + chunkLength;
  }
  throw new Error("No JSON chunk found in GLB.");
}

/** Duration of an animation = max accessor max-time across its samplers. */
function animationDuration(gltf, animation) {
  let maxTime = 0;
  for (const sampler of animation.samplers ?? []) {
    const accessor = gltf.accessors?.[sampler.input];
    if (accessor && Array.isArray(accessor.max) && accessor.max.length) {
      maxTime = Math.max(maxTime, accessor.max[0]);
    }
  }
  return maxTime;
}

function main() {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const target = process.argv[2]
    ? resolve(process.argv[2])
    : join(scriptDir, "courier.glb");

  let gltf;
  try {
    gltf = parseGlbJson(readFileSync(target));
  } catch (err) {
    console.error(`✗ Could not read ${target}: ${err.message}`);
    process.exit(1);
  }

  const nodeNames = new Set((gltf.nodes ?? []).map((n) => n.name).filter(Boolean));
  const meshNames = (gltf.meshes ?? []).map((m) => m.name ?? "");
  const allNames = [...nodeNames, ...meshNames];

  console.log(`\n========== ORBIT courier.glb VALIDATION ==========`);
  console.log(`File: ${target}`);
  const problems = [];

  // Hard-required nodes (code throws if missing).
  for (const name of HARD_REQUIRED_NODES) {
    if (nodeNames.has(name)) {
      console.log(`✓ node ${name}`);
    } else {
      console.log(`✗ MISSING node ${name}  (code throws without it)`);
      problems.push(`node ${name}`);
    }
  }

  // Soft nodes (idle animation looks wrong if missing, but no throw).
  for (const name of SOFT_NODES) {
    console.log(
      nodeNames.has(name)
        ? `✓ node ${name}`
        : `! soft-missing node ${name}  (idle breathing won't drive it)`,
    );
  }

  // Delivery_Bag mesh/node prefix.
  const hasBag = allNames.some((n) => n.startsWith(BAG_MESH_PREFIX));
  if (hasBag) {
    console.log(`✓ mesh/node starting with "${BAG_MESH_PREFIX}"`);
  } else {
    console.log(`✗ MISSING mesh/node starting with "${BAG_MESH_PREFIX}"`);
    problems.push(`${BAG_MESH_PREFIX}* mesh`);
  }

  // Run animation clip > 0.3s.
  const animations = gltf.animations ?? [];
  let longest = 0;
  let longestName = "";
  for (const anim of animations) {
    const d = animationDuration(gltf, anim);
    if (d > longest) {
      longest = d;
      longestName = anim.name ?? "(unnamed)";
    }
  }
  if (longest > MIN_RUN_DURATION) {
    console.log(`✓ run animation "${longestName}" (~${longest.toFixed(2)}s)`);
  } else {
    console.log(
      `✗ NO animation clip > ${MIN_RUN_DURATION}s (longest ~${longest.toFixed(2)}s). ` +
        `courier.tsx throws "The courier run animation is missing."`,
    );
    problems.push("run animation clip");
  }

  // Draco hint (informational).
  const usesDraco = (gltf.extensionsUsed ?? []).includes(
    "KHR_draco_mesh_compression",
  );
  console.log(usesDraco ? `✓ Draco compression present` : `! Draco not detected (optional, reduces size)`);

  console.log(`==================================================`);
  if (problems.length === 0) {
    console.log(`SUCCESS: ${target} satisfies the ORBIT courier contract.`);
    process.exit(0);
  }
  console.log(`FAIL: ${problems.length} contract problem(s):`);
  for (const p of problems) console.log(`  - ${p}`);
  console.log(
    `Fix in Blender (see orbit-courier-fixer.py) and re-export before using.`,
  );
  process.exit(1);
}

main();
