"use client";

import { ThemeProvider as NextThemeProvider } from "next-themes";
import type { ReactNode } from "react";

/**
 * App theme provider (next-themes). Uses the `class` strategy so Tailwind's
 * `dark:` variants and the `.dark` CSS variables in globals.css apply. Defaults
 * to the OS preference; the ThemeToggle lets users override and the choice is
 * persisted. `disableTransitionOnChange` avoids a color flash on switch.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </NextThemeProvider>
  );
}
