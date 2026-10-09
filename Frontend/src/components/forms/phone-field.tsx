"use client";

import { useId, useState } from "react";
import type { FieldError } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DIALING_COUNTRIES,
  DEFAULT_DIAL_ISO,
  toE164,
} from "@/lib/phone/country-codes";
import { cn } from "cn";

export interface PhoneFieldProps {
  label: string;
  /** Called with the composed E.164 value (e.g. "+66918241788") or "". */
  onChange: (e164: string) => void;
  error?: FieldError;
  hint?: string;
  disabled?: boolean;
}

/**
 * Phone input with a country dialing-code selector. The user picks a country
 * (🇹🇭 +66 by default) and types the local number; the field composes a valid
 * E.164 string (stripping a leading 0) and reports it via `onChange`, so the
 * customer never types the "+66" prefix themselves.
 */
export function PhoneField({
  label,
  onChange,
  error,
  hint,
  disabled,
}: PhoneFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const [iso, setIso] = useState(DEFAULT_DIAL_ISO);
  const [local, setLocal] = useState("");

  const dialCodeFor = (code: string) =>
    DIALING_COUNTRIES.find((c) => c.iso === code)?.dialCode ?? "66";

  const emit = (nextIso: string, nextLocal: string) => {
    onChange(toE164(dialCodeFor(nextIso), nextLocal));
  };

  const describedBy =
    [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") ||
    undefined;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <div className="flex gap-2">
        <select
          aria-label="Country dialing code"
          disabled={disabled}
          value={iso}
          onChange={(e) => {
            setIso(e.target.value);
            emit(e.target.value, local);
          }}
          className="h-8 shrink-0 rounded-lg border border-input bg-transparent px-2 text-sm disabled:opacity-50"
        >
          {DIALING_COUNTRIES.map((c) => (
            <option key={c.iso} value={c.iso}>
              {c.flag} +{c.dialCode}
            </option>
          ))}
        </select>
        <Input
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="918241788"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn("flex-1", error && "border-destructive")}
          value={local}
          onChange={(e) => {
            setLocal(e.target.value);
            emit(iso, e.target.value);
          }}
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
