"use client";

import { io, type Socket } from "socket.io-client";
import { socketNamespaceUrl } from "@/lib/config/runtime";
import { getAccessToken } from "@/lib/auth/session-store";

/**
 * Socket.IO client singleton for the `/tracking` namespace (design.md §7).
 * One instance for the whole app, created when the session first populates
 * and destroyed on logout. The access token is passed only via
 * `handshake.auth.accessToken` (never a query string), matching the backend
 * gateway (src/realtime/tracking.gateway.ts).
 */

export const SERVER_EVENTS = {
  statusUpdated: "shipment:status-updated",
  assignmentUpdated: "shipment:assignment-updated",
  locationUpdated: "shipment:location-updated",
  notificationCreated: "notification:created",
} as const;

let socket: Socket | null = null;

export function getTrackingSocket(): Socket {
  if (socket) return socket;
  socket = io(socketNamespaceUrl, {
    // Start with polling and upgrade to websocket. A websocket-only transport
    // can fail behind proxies/CDNs (e.g. Render + Cloudflare) that don't
    // complete the direct upgrade, leaving the client stuck "Connecting…".
    transports: ["polling", "websocket"],
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10_000,
    auth: (cb) => cb({ accessToken: getAccessToken() ?? "" }),
  });
  return socket;
}

export function connectTrackingSocket(): Socket {
  const s = getTrackingSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectTrackingSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

/** Re-apply the latest access token before a manual reconnect. */
export function refreshSocketAuth(): void {
  if (socket) {
    socket.auth = { accessToken: getAccessToken() ?? "" };
  }
}
