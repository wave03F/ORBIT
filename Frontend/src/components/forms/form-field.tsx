"use client";

import { useId, useState } from "react";
import type {
  FieldError,
  UseFormRegisterReturn,
} from "react-hook-form";
import { Eye, EyeOff } from "lucide-react";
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
 * (design.md §8.3, Requirement 18.4). Password fields get an accessible
 * show/hide toggle.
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

  const isPassword = type === "password";
  const [reveal, setReveal] = useState(false);
  const inputType = isPassword && reveal ? "text" : type;

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <div className="relative">
        <Input
          id={id}
          type={inputType}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn(error && "border-destructive", isPassword && "pr-10")}
          {...registration}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setReveal((v) => !v)}
            disabled={disabled}
            aria-label={reveal ? "Hide password" : "Show password"}
            aria-pressed={reveal}
            className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            {reveal ? (
              <EyeOff className="size-4" aria-hidden />
            ) : (
              <Eye className="size-4" aria-hidden />
            )}
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
