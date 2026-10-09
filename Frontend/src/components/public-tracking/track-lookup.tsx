"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Tracking-number lookup form for the `/track` landing. Navigates to
 * `/track/[trackingNumber]` on submit; the detail page handles found /
 * not-found uniformly.
 */
export function TrackLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");

  return (
    <div className="space-y-6">
      <Link
        href="/"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        ← Orbit Delivery
      </Link>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          Track a shipment
        </h1>
        <p className="text-muted-foreground">
          Enter your tracking number to see its status in real time. No account
          needed.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const next = value.trim();
          if (next) router.push(`/track/${encodeURIComponent(next)}`);
        }}
        className="flex items-end gap-2"
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="trackingNumber">Tracking number</Label>
          <Input
            id="trackingNumber"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="ORB-XXXXXXXXXXXX"
            autoFocus
          />
        </div>
        <Button type="submit">Track</Button>
      </form>
    </div>
  );
}
