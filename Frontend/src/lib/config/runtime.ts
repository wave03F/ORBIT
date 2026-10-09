/**
 * Runtime configuration (design.md §6, Requirement 1.1/17.1). Reads the
 * ORBIT backend REST origin and Socket.IO origin from `NEXT_PUBLIC_*`
 * environment variables so the generated client and socket singleton point
 * at the right backend per deployment. Values are read once at module load.
 */

function readOrigin(name: string, value: string | undefined, fallback: string): string {
  const raw = value?.trim();
  if (!raw) return fallback;
  try {
    // Normalize (strip trailing slash); throws on an invalid URL.
    return new URL(raw).origin;
  } catch {
    if (typeof console !== "undefined") {
      console.warn(`Invalid ${name}: ${raw}; falling back to ${fallback}`);
    }
    return fallback;
  }
}

const DEFAULT_API_ORIGIN = "http://localhost:3000";
const DEFAULT_SOCKET_ORIGIN = "http://localhost:3000";

export const apiOrigin = readOrigin(
  "NEXT_PUBLIC_ORBIT_API_ORIGIN",
  process.env.NEXT_PUBLIC_ORBIT_API_ORIGIN,
  DEFAULT_API_ORIGIN,
);

export const socketOrigin = readOrigin(
  "NEXT_PUBLIC_ORBIT_SOCKET_ORIGIN",
  process.env.NEXT_PUBLIC_ORBIT_SOCKET_ORIGIN,
  DEFAULT_SOCKET_ORIGIN,
);

/** The versioned REST base, e.g. `http://localhost:3000/api/v1`. */
export const apiBaseUrl = `${apiOrigin}/api/v1`;

/** The Socket.IO `/tracking` namespace URL. */
export const socketNamespaceUrl = `${socketOrigin}/tracking`;
