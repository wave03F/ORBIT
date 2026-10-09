import { formatDateTime, statusLabel } from "@/lib/format/shipment-format";
import type { TimelineEventView } from "@/lib/shipments/types";

/**
 * Shipment tracking timeline. Renders each event with its description,
 * status transition, optional location, and timestamp. `visibility`
 * (PUBLIC/INTERNAL) is shown as a small marker for roles that receive
 * internal events; the backend already filters what each role may see.
 */
export function Timeline({ events }: { events: TimelineEventView[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No events yet.</p>;
  }
  return (
    <ol className="space-y-4">
      {events.map((event) => (
        <li key={event.sequence} className="flex gap-3">
          <div
            aria-hidden
            className="mt-1 size-2 shrink-0 rounded-full bg-primary"
          />
          <div className="space-y-0.5">
            <p className="text-sm font-medium">
              {event.toStatus ? statusLabel(event.toStatus) : event.type}
            </p>
            <p className="text-sm text-muted-foreground">{event.description}</p>
            {event.locationText ? (
              <p className="text-xs text-muted-foreground">
                {event.locationText}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {formatDateTime(event.occurredAt)}
              {event.visibility === "INTERNAL" ? " · internal" : ""}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
