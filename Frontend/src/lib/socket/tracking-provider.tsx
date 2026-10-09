"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  connectTrackingSocket,
  disconnectTrackingSocket,
  getTrackingSocket,
  refreshSocketAuth,
  SERVER_EVENTS,
} from "@/lib/socket/tracking-client";
import {
  applyStatusUpdated,
  applyAssignmentUpdated,
  applyLocationUpdated,
  applyNotificationCreated,
} from "@/lib/socket/invalidation-map";
import { shipmentKeys } from "@/lib/api/query-keys";
import { refreshSession } from "@/lib/auth/refresh";
import { isAuthenticated } from "@/lib/auth/session-store";

const MAX_ROOMS = 50;

type Connectivity = "connecting" | "connected" | "disconnected";

interface TrackingContextValue {
  connectivity: Connectivity;
  subscribe: (shipmentId: string) => void;
  unsubscribe: (shipmentId: string) => void;
}

const TrackingContext = createContext<TrackingContextValue | null>(null);

export function TrackingProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [connectivity, setConnectivity] = useState<Connectivity>("disconnected");
  // LRU of active subscriptions (most-recently-used last).
  const roomsRef = useRef<string[]>([]);
  const refreshedOnceRef = useRef(false);

  const emitSubscribe = useCallback((shipmentId: string) => {
    getTrackingSocket().emit("tracking:subscribe", { shipmentId });
  }, []);
  const emitUnsubscribe = useCallback((shipmentId: string) => {
    getTrackingSocket().emit("tracking:unsubscribe", { shipmentId });
  }, []);

  const subscribe = useCallback(
    (shipmentId: string) => {
      const rooms = roomsRef.current;
      const existing = rooms.indexOf(shipmentId);
      if (existing !== -1) {
        rooms.splice(existing, 1);
        rooms.push(shipmentId);
        return;
      }
      // Evict the least-recently-used when at capacity (Requirement 12.5).
      if (rooms.length >= MAX_ROOMS) {
        const evicted = rooms.shift();
        if (evicted) emitUnsubscribe(evicted);
      }
      rooms.push(shipmentId);
      emitSubscribe(shipmentId);
    },
    [emitSubscribe, emitUnsubscribe],
  );

  const unsubscribe = useCallback(
    (shipmentId: string) => {
      const rooms = roomsRef.current;
      const idx = rooms.indexOf(shipmentId);
      if (idx !== -1) {
        rooms.splice(idx, 1);
        emitUnsubscribe(shipmentId);
      }
    },
    [emitUnsubscribe],
  );

  useEffect(() => {
    if (!isAuthenticated()) return;
    const socket = connectTrackingSocket();
    queueMicrotask(() => setConnectivity("connecting"));

    const onConnect = () => {
      setConnectivity("connected");
      refreshedOnceRef.current = false;
      // Re-subscribe + refetch every active room (no backlog on the server).
      for (const shipmentId of roomsRef.current) {
        emitSubscribe(shipmentId);
        queryClient.invalidateQueries({
          queryKey: shipmentKeys.detail(shipmentId),
        });
      }
    };
    const onDisconnect = () => setConnectivity("disconnected");
    const onConnectError = (err: unknown) => {
      const code = (err as { data?: { code?: string } })?.data?.code;
      if (
        (code === "INVALID_TOKEN" || code === "AUTHENTICATION_REQUIRED") &&
        !refreshedOnceRef.current
      ) {
        refreshedOnceRef.current = true;
        refreshSession()
          .then(() => {
            refreshSocketAuth();
            socket.connect();
          })
          .catch(() => {
            /* terminal handler clears session + redirects */
          });
      }
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on(SERVER_EVENTS.statusUpdated, (p) => applyStatusUpdated(queryClient, p));
    socket.on(SERVER_EVENTS.assignmentUpdated, (p) =>
      applyAssignmentUpdated(queryClient, p),
    );
    socket.on(SERVER_EVENTS.locationUpdated, (p) =>
      applyLocationUpdated(queryClient, p),
    );
    socket.on(SERVER_EVENTS.notificationCreated, (p) =>
      applyNotificationCreated(queryClient, p),
    );

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off(SERVER_EVENTS.statusUpdated);
      socket.off(SERVER_EVENTS.assignmentUpdated);
      socket.off(SERVER_EVENTS.locationUpdated);
      socket.off(SERVER_EVENTS.notificationCreated);
    };
  }, [queryClient, emitSubscribe]);

  return (
    <TrackingContext.Provider value={{ connectivity, subscribe, unsubscribe }}>
      {children}
    </TrackingContext.Provider>
  );
}

/**
 * Subscribe to a shipment's realtime room for the lifetime of the calling
 * component (design.md §7). Only subscribe/unsubscribe are exposed — never a
 * generic emit (Requirement 12.12).
 */
export function useTrackingSubscription(shipmentId: string | null): void {
  const ctx = useContext(TrackingContext);
  useEffect(() => {
    if (!ctx || !shipmentId) return;
    ctx.subscribe(shipmentId);
    return () => ctx.unsubscribe(shipmentId);
  }, [ctx, shipmentId]);
}

export function useConnectivity(): Connectivity {
  const ctx = useContext(TrackingContext);
  return ctx?.connectivity ?? "disconnected";
}

export function useTrackingProviderPresent(): boolean {
  return useContext(TrackingContext) !== null;
}

/** Tear down the socket on logout (called by the auth flow). */
export function teardownTracking(): void {
  disconnectTrackingSocket();
}
