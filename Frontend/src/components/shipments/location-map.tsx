"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap, Marker as LeafletMarker } from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * The one component that touches Leaflet (design.md §9.1). Renders a marker +
 * pan/zoom over CARTO free basemap tiles. The tile provider is isolated here
 * so a future change touches only this file. Leaflet is imported dynamically
 * inside an effect to keep it out of the SSR bundle.
 */
export interface LocationMapProps {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  headingDegrees?: number | null;
}

const CARTO_TILES =
  "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

export function LocationMap({
  latitude,
  longitude,
  accuracyMeters,
}: LocationMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<LeafletMarker | null>(null);
  const circleRef = useRef<import("leaflet").Circle | null>(null);

  // Initialize the map once.
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((L) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const map = L.map(containerRef.current, {
        center: [latitude, longitude],
        zoom: 14,
        scrollWheelZoom: false,
      });
      L.tileLayer(CARTO_TILES, {
        attribution: CARTO_ATTRIBUTION,
        maxZoom: 19,
      }).addTo(map);
      markerRef.current = L.marker([latitude, longitude]).addTo(map);
      mapRef.current = map;
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // Initialize once; subsequent coordinate changes handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update marker + accuracy circle on coordinate change.
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((L) => {
      if (cancelled) return;
      const map = mapRef.current;
      const marker = markerRef.current;
      if (!map || !marker) return;
      marker.setLatLng([latitude, longitude]);
      map.panTo([latitude, longitude]);
      if (accuracyMeters != null) {
        if (circleRef.current) {
          circleRef.current.setLatLng([latitude, longitude]);
          circleRef.current.setRadius(accuracyMeters);
        } else {
          circleRef.current = L.circle([latitude, longitude], {
            radius: accuracyMeters,
            color: "#5c6bc0",
            fillColor: "#5c6bc0",
            fillOpacity: 0.12,
            weight: 1,
          }).addTo(map);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [latitude, longitude, accuracyMeters]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={`Map showing location at ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`}
      className="h-64 w-full overflow-hidden rounded-lg border md:h-80"
    />
  );
}
