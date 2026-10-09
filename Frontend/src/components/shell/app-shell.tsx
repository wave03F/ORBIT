"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { OrbitLogo } from "@/components/brand/orbit-logo";
import { navItemsForRole } from "@/components/shell/nav-items";
import { useUnreadCount } from "@/hooks/queries/use-notifications";
import { useConnectivity } from "@/lib/socket/tracking-provider";
import { ThemeToggle } from "@/components/providers/theme-toggle";
import { LanguageToggle } from "@/components/providers/language-toggle";
import { useT } from "@/components/providers/i18n-provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "cn";

/** Maps a nav href to its i18n key so labels localize with the UI. */
const NAV_I18N: Record<string, Parameters<ReturnType<typeof useT>>[0]> = {
  "/dashboard": "nav.dashboard",
  "/shipments": "nav.shipments",
  "/assignments": "nav.assignments",
  "/scan": "nav.scan",
  "/profile": "nav.profile",
  "/users": "nav.users",
  "/customers": "nav.customers",
  "/couriers": "nav.couriers",
  "/analytics": "nav.analytics",
  "/audit-logs": "nav.auditLogs",
  "/notifications": "nav.notifications",
  "/account": "nav.account",
};

/**
 * Authenticated application shell (design.md §4, Requirement 1.8–1.10). A
 * header with role-appropriate navigation on ≥768px, a collapsible drawer
 * below 768px, and the sign-out / sign-out-everywhere controls. The page's
 * own <h1> is rendered by each page for route-level focus (design.md §12).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { role, logout } = useAuth();
  const t = useT();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const unread = useUnreadCount();
  const connectivity = useConnectivity();

  if (!role) return null;
  const items = navItemsForRole(role);
  const unreadCount = unread.data?.count ?? 0;

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const handleSignOut = async () => {
    await logout();
    router.replace("/login");
  };

  const navLinks = (onNavigate?: () => void) =>
    items.map((item) => (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={isActive(item.href) ? "page" : undefined}
        className={cn(
          "flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors hover:bg-muted",
          isActive(item.href)
            ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
            : "text-slate-500 hover:bg-slate-100 hover:text-indigo-700 dark:text-slate-400 dark:hover:bg-slate-800",
        )}
      >
        {NAV_I18N[item.href] ? t(NAV_I18N[item.href]) : item.label}
        {item.href === "/notifications" && unreadCount > 0 ? (
          <Badge variant="default" aria-label={`${unreadCount} unread`}>
            {unreadCount}
          </Badge>
        ) : null}
      </Link>
    ));

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_6%_15%,_#fcfcfb_0%,_#f7f7f5_38%,_#f1f1ee_100%)] text-indigo-950 dark:bg-[radial-gradient(ellipse_at_6%_15%,_#10153a_0%,_#0b0f2e_50%,_#0d1130_100%)] dark:text-slate-50">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-4 border-b border-slate-200/70 bg-white/70 px-4 backdrop-blur-md dark:border-slate-700/50 dark:bg-slate-900/50">
        {/* Mobile drawer trigger (<768px) */}
        <div className="md:hidden">
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open navigation">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64">
              <SheetHeader>
                <SheetTitle>
                  <OrbitLogo size="sm" href={null} />
                </SheetTitle>
              </SheetHeader>
              <nav className="flex flex-col gap-1 px-2" aria-label="Primary">
                {navLinks(() => setDrawerOpen(false))}
              </nav>
              <div className="mt-auto flex flex-col gap-2 p-4">
                <Button variant="outline" onClick={handleSignOut}>
                  Sign out
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>

        <OrbitLogo href="/dashboard" size="sm" />

        {/* Desktop nav (≥768px) */}
        <nav
          className="ml-6 hidden items-center gap-1 md:flex"
          aria-label="Primary"
        >
          {navLinks()}
        </nav>

        <div className="ml-auto hidden items-center gap-2 md:flex">
          <span
            role="status"
            aria-live="polite"
            className={cn(
              "flex items-center gap-1.5 text-xs",
              connectivity === "connected"
                ? "text-muted-foreground"
                : "text-amber-600",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                connectivity === "connected"
                  ? "bg-primary"
                  : connectivity === "connecting"
                    ? "bg-brand"
                    : "bg-muted-foreground",
              )}
            />
            {connectivity === "connected"
              ? t("shell.live")
              : connectivity === "connecting"
                ? t("shell.connecting")
                : t("shell.offline")}
          </span>
          <LanguageToggle />
          <ThemeToggle />
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            {t("shell.signOut")}
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
    </div>
  );
}
