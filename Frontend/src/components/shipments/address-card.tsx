import { renderAddress } from "@/lib/format/address";
import type {
  AddressValueView,
  RedactedAddressView,
} from "@/lib/shipments/types";

/**
 * Renders an address via `renderAddress` (design.md §11) — the only address
 * interpreter. Full addresses show contact + street lines; redacted ones
 * show locality + postal code only. Never inspects role.
 */
export function AddressCard({
  title,
  address,
}: {
  title: string;
  address: AddressValueView | RedactedAddressView;
}) {
  const a = renderAddress(address);
  return (
    <div className="rounded-lg border p-4">
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      <address className="space-y-0.5 text-sm not-italic text-muted-foreground">
        {a.full ? (
          <>
            <p className="text-foreground">{a.contactName}</p>
            <p>{a.contactPhone}</p>
            <p>{a.line1}</p>
            {a.line2 ? <p>{a.line2}</p> : null}
          </>
        ) : null}
        <p>
          {a.city}, {a.stateOrProvince} {a.postalCode}
        </p>
        <p>{a.countryCode}</p>
        {a.full && a.instructions ? (
          <p className="mt-1 italic">{a.instructions}</p>
        ) : null}
      </address>
    </div>
  );
}
