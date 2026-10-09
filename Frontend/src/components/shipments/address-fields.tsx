"use client";

import type {
  UseFormRegister,
  FieldErrors,
  FieldError,
  Path,
  FieldValues,
} from "react-hook-form";
import { FormField } from "@/components/forms/form-field";

/**
 * Address_Value field group, reused by the shipment create and edit forms.
 * Generic over the form shape; `prefix` is the dotted path to the address
 * object (e.g. "pickupAddress"). Boundary validation is handled by the zod
 * resolver on the parent form.
 */
export function AddressFields<T extends FieldValues>({
  legend,
  prefix,
  register,
  errors,
}: {
  legend: string;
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

  return (
    <fieldset className="space-y-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Contact name"
          registration={register(field("contactName"))}
          error={errAt("contactName")}
        />
        <FormField
          label="Contact phone"
          type="tel"
          placeholder="+15551234567"
          registration={register(field("contactPhone"))}
          error={errAt("contactPhone")}
        />
      </div>
      <FormField
        label="Address line 1"
        registration={register(field("line1"))}
        error={errAt("line1")}
      />
      <FormField
        label="Address line 2 (optional)"
        registration={register(field("line2"))}
        error={errAt("line2")}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="City"
          registration={register(field("city"))}
          error={errAt("city")}
        />
        <FormField
          label="State / province"
          registration={register(field("stateOrProvince"))}
          error={errAt("stateOrProvince")}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Postal code"
          registration={register(field("postalCode"))}
          error={errAt("postalCode")}
        />
        <FormField
          label="Country code"
          placeholder="US"
          hint="ISO 3166-1 alpha-2, e.g. US."
          registration={register(field("countryCode"))}
          error={errAt("countryCode")}
        />
      </div>
      <FormField
        label="Delivery instructions (optional)"
        registration={register(field("instructions"))}
        error={errAt("instructions")}
      />
    </fieldset>
  );
}
