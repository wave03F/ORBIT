/**
 * One-time asset fix: re-encode the courier/world GLB textures from WebP to
 * PNG and drop the EXT_texture_webp extension.
 *
 * Why: three.js decodes EXT_texture_webp with `new Image()`, which is
 * unavailable in a Web Worker — so when GLTFLoader runs alongside the DRACO
 * worker the WebP textures silently fail and every textured material renders
 * white (only `baseColorFactor`-driven materials like the dark strap show).
 * Converting to PNG removes the extension entirely so the stock GLTFLoader
 * loads the textures on the main thread. Run once with:
 *   node scripts/convert-webp-glb.mjs
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { textureCompress } from "@gltf-transform/functions";
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const modelsDir = join(scriptDir, "..", "public", "models");
const FILES = ["courier.glb", "whimsical-world.glb"];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

for (const file of FILES) {
  const path = join(modelsDir, file);
  const document = await io.read(path);

  const before = document
    .getRoot()
    .listTextures()
    .map((t) => t.getMimeType());

  // Re-encode every texture to PNG (removes WebP payloads).
  await document.transform(
    textureCompress({ encoder: sharp, targetFormat: "png" }),
  );

  // Drop the WebP extension so it is no longer declared required/used.
  for (const ext of document.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === "EXT_texture_webp") ext.dispose();
  }

  await io.write(path, document);

  const after = document
    .getRoot()
    .listTextures()
    .map((t) => t.getMimeType());
  console.log(`${file}: ${before.join(",")} -> ${after.join(",")}`);
}

console.log("Done. Textures converted to PNG; EXT_texture_webp removed.");
