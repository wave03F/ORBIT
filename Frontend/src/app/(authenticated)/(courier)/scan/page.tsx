"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@/lib/api/client";
import { isApiError } from "@/lib/errors/api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBanner } from "@/components/feedback/error-banner";

interface QrResolveResult {
  shipmentId: string;
}

/**
 * QR resolution for ADMIN and the active courier (Requirement 13.3–13.7).
 * Supports manual payload entry and, where the browser exposes
 * `BarcodeDetector`, camera-based scanning (permission requested only on
 * activation). On success it navigates to the resolved shipment. Hidden from
 * CUSTOMER by the COURIER route group gate + nav.
 */
export default function ScanPage() {
  const router = useRouter();
  const [payload, setPayload] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const resolve = async (value: string) => {
    setError(null);
    setPending(true);
    try {
      const result = await apiRequest<QrResolveResult>("/qr/resolve", {
        method: "POST",
        body: { payload: value },
      });
      stopCamera();
      router.push(`/shipments/${result.shipmentId}`);
    } catch (e) {
      setError(e);
      if (isApiError(e) && e.code === "RESOURCE_NOT_FOUND") {
        setError({ code: "RESOURCE_NOT_FOUND", message: "No shipment matched that code." });
      }
    } finally {
      setPending(false);
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  };

  const startCamera = async () => {
    setError(null);
    const Detector = (
      globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }
    ).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setError({
        code: "FEATURE_DISABLED",
        message: "Camera scanning isn't supported here — enter the code manually.",
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setScanning(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new Detector({ formats: ["qr_code"] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes[0]?.rawValue) {
            await resolve(codes[0].rawValue);
            return;
          }
        } catch {
          /* transient detect failure — keep scanning */
        }
        if (streamRef.current) requestAnimationFrame(() => void tick());
      };
      void tick();
    } catch {
      setError({
        code: "FORBIDDEN",
        message: "Camera permission was denied.",
      });
      stopCamera();
    }
  };

  useEffect(() => () => stopCamera(), []);

  return (
    <div className="mx-auto max-w-md space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Scan a shipment QR</h1>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (payload.trim()) void resolve(payload.trim());
        }}
        className="space-y-3"
      >
        <div className="space-y-1.5">
          <Label htmlFor="payload">QR payload</Label>
          <Input
            id="payload"
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            placeholder="Paste the scanned QR contents"
            maxLength={2048}
          />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending || payload.trim() === ""}>
            {pending ? "Resolving…" : "Resolve"}
          </Button>
          {scanning ? (
            <Button type="button" variant="outline" onClick={stopCamera}>
              Stop camera
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={() => void startCamera()}>
              Use camera
            </Button>
          )}
        </div>
      </form>

      {scanning ? (
        <video
          ref={videoRef}
          className="w-full rounded-lg border"
          muted
          playsInline
        />
      ) : null}

      {error ? <ErrorBanner error={error} /> : null}
    </div>
  );
}
