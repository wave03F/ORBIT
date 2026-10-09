"use client";

import { useId } from "react";
import type {
  FieldError,
  UseFormRegisterReturn,
} from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

export interface FormFieldProps {
  label: string;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  registration: UseFormRegisterReturn;
  error?: FieldError;
  /** Optional hint rendered below the label (also announced via aria). */
  hint?: string;
  disabled?: boolean;
}

/**
 * Thin wrapper binding a react-hook-form field to a shadcn Input, surfacing
 * the zod/server error through `aria-describedby` and `aria-invalid`
 * (design.md §8.3, Requirement 18.4).
 */
export function FormField({
  label,
  type = "text",
  autoComplete,
  placeholder,
  registration,
  error,
  hint,
  disabled,
}: FormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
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
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        className={cn(error && "border-destructive")}
        {...registration}
      />
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
