import { formatMoney } from "@/lib/format/shipment-format";
import type { PackageView } from "@/lib/shipments/types";

export function PackageCard({ pkg }: { pkg: PackageView }) {
  return (
    <div className="rounded-lg border p-4">
      <h3 className="mb-2 text-sm font-medium">Package</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Description</dt>
        <dd>{pkg.description}</dd>
        <dt className="text-muted-foreground">Weight</dt>
        <dd>{pkg.weightGrams} g</dd>
        <dt className="text-muted-foreground">Dimensions</dt>
        <dd>
          {pkg.lengthMm} × {pkg.widthMm} × {pkg.heightMm} mm
        </dd>
        <dt className="text-muted-foreground">Declared value</dt>
        <dd>{formatMoney(pkg.declaredValueCents, pkg.currency)}</dd>
        {pkg.specialInstructions ? (
          <>
            <dt className="text-muted-foreground">Instructions</dt>
            <dd>{pkg.specialInstructions}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}
