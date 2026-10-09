"use client";

import type {
  UseFormRegister,
  FieldErrors,
  FieldError,
  Path,
  FieldValues,
} from "react-hook-form";
import { FormField } from "@/components/forms/form-field";

/** Package_Value field group, reused by shipment create and edit forms. */
export function PackageFields<T extends FieldValues>({
  prefix,
  register,
  errors,
}: {
  prefix: string;
  register: UseFormRegister<T>;
  errors: FieldErrors;
}) {
  const field = (name: string) => `${prefix}.${name}` as Path<T>;
  const errAt = (name: string): FieldError | undefined => {
    const group = (errors as Record<string, unknown>)?.[prefix] as
      | Record<string, FieldError>
      | undefined;
    return group?.[name];
  };
  const numeric = (name: string) =>
    register(field(name), { valueAsNumber: true });

  return (
    <fieldset className="space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">Package</legend>
      <FormField
        label="Description"
        registration={register(field("description"))}
        error={errAt("description")}
      />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <FormField
          label="Weight (g)"
          type="number"
          registration={numeric("weightGrams")}
          error={errAt("weightGrams")}
        />
        <FormField
          label="Length (mm)"
          type="number"
          registration={numeric("lengthMm")}
          error={errAt("lengthMm")}
        />
        <FormField
          label="Width (mm)"
          type="number"
          registration={numeric("widthMm")}
          error={errAt("widthMm")}
        />
        <FormField
          label="Height (mm)"
          type="number"
          registration={numeric("heightMm")}
          error={errAt("heightMm")}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Declared value (cents)"
          type="number"
          registration={numeric("declaredValueCents")}
          error={errAt("declaredValueCents")}
        />
        <FormField
          label="Currency"
          placeholder="USD"
          hint="ISO 4217, e.g. USD."
          registration={register(field("currency"))}
          error={errAt("currency")}
        />
      </div>
      <FormField
        label="Special instructions (optional)"
        registration={register(field("specialInstructions"))}
        error={errAt("specialInstructions")}
      />
    </fieldset>
  );
}
