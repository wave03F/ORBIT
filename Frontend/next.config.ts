import type { NextConfig } from "next";

/**
 * CSP mitigation for the `localStorage` Refresh_Token tradeoff
 * (design.md §14.1). `connect-src` is scoped to the configured backend REST
 * and Socket.IO origins — no wildcard. `img-src` permits `data:` (QR
 * object-URL blobs, §6.2) and the CARTO tile host (§9.1). The landing page's
 * 3D hero loads its DRACO decoder and `.glb` assets entirely from `'self'`
 * (self-hosted under /public/draco), so no third-party CDN exception is
 * needed; `worker-src` allows `blob:` for the decoder worker.
 */
const API_ORIGIN =
  process.env.NEXT_PUBLIC_ORBIT_API_ORIGIN?.trim() || "http://localhost:3000";
const SOCKET_ORIGIN =
  process.env.NEXT_PUBLIC_ORBIT_SOCKET_ORIGIN?.trim() || "http://localhost:3000";

const CARTO = "https://*.basemaps.cartocdn.com";

const IS_DEV = process.env.NODE_ENV !== "production";

function contentSecurityPolicy(): string {
  // `wasm-unsafe-eval` lets the DRACO wasm decoder instantiate; Next.js dev
  // mode additionally needs `unsafe-eval` for its debugging features, so it
  // is included only outside production. `blob:` is permitted in `img-src`
  // AND `connect-src` because three.js loads GLB textures by fetching a
  // `blob:` object URL (without it: "GLTFLoader: Couldn't load texture blob:").
  const scriptSrc = IS_DEV
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:"
    : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:";
  return [
    "default-src 'self'",
    scriptSrc,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${CARTO}`,
    `connect-src 'self' blob: data: ${API_ORIGIN} ${SOCKET_ORIGIN}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy(),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(self), camera=(self)",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
