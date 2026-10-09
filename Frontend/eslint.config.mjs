import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // @react-three/fiber's useFrame/useThree contract is built on mutating
    // Object3D/camera properties and ref-held scratch objects every frame
    // (allocating new objects per frame would defeat the GC-pressure
    // optimization the library exists for). The newer react-hooks
    // immutability/use-memo rules assume plain React state and flag this
    // established r3f pattern as a bug; it is not one in this file.
    files: [
      "src/components/marketing/orbit-delivery-hero/planet-scene.tsx",
      "src/components/marketing/orbit-delivery-hero/courier.tsx",
    ],
    rules: {
      "react-hooks/immutability": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Third-party DRACO decoder (minified vendor JS/wasm wrapper, self-hosted
    // under public/draco) and other static assets — not app source.
    "public/**",
    // One-off Node build/asset scripts (dump-openapi, webp conversion, GLB
    // validator) run outside the app bundle.
    "scripts/**",
    // openapi-typescript generated client (not hand-edited).
    "src/lib/api/generated/**",
  ]),
]);

export default eslintConfig;
