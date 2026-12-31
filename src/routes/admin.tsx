import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  Loader2,
  LogOut,
  MailCheck,
  Menu,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/error-boundary";
import { AdminLiveProvider, BOOTSTRAP_ADMIN_EMAIL, useAdminLive } from "@/lib/admin-live";
import { adminSections } from "@/lib/admin-sections";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "UNITYSUB Admin Sign-In" },
      { name: "description", content: "Secure UNITYSUB administration sign-in." },
      { property: "og:title", content: "UNITYSUB Admin Sign-In" },
      { property: "og:description", content: "Secure access to UNITYSUB administration." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <ErrorBoundary>
      <AdminLiveProvider>
        <AdminLayoutInner />
      </AdminLiveProvider>
    </ErrorBoundary>
  );
}

function AdminSignInGate() {
  const {
    user,
    authReady,
    isUnverifiedBootstrapAdmin,
    signingIn,
    authError,
    authNotice,
    signInWithGoogle,
    signInWithEmail,
    resendAdminVerification,
    signOutAdmin,
  } = useAdminLive();

  const [email, setEmail] = useState(BOOTSTRAP_ADMIN_EMAIL);
  const [password, setPassword] = useState("");

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) return;
    await signInWithEmail(email, password);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Checking admin session…
        </div>
      </div>
    );
  }

  if (user && !isUnverifiedBootstrapAdmin) {
    return (
      <div className="mx-auto my-10 max-w-md rounded-lg border border-border bg-card p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-admin-warning" />
          <div className="min-w-0 space-y-2">
            <h1 className="text-lg font-semibold">Admin access required</h1>
            <p className="text-sm leading-6 text-muted-foreground">
              You are signed in as <span className="font-medium text-foreground">{user.email}</span>
              , which is not authorized for UNITYSUB administration. Sign out and sign in with your
              admin account (
              <span className="font-medium text-foreground">{BOOTSTRAP_ADMIN_EMAIL}</span>).
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => void signOutAdmin()}>
                <LogOut className="size-4" />
                Sign out
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/">Back to app</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto my-8 max-w-md rounded-lg border border-border bg-card p-6 sm:p-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-border">
          <img
            src="/assets/aistudio/unitylogo_fed8b654.jpeg"
            alt="UNITYSUB"
            className="size-full scale-125 object-cover"
          />
        </div>
        <div>
          <h1 className="text-lg font-bold">Admin Sign-In</h1>
          <p className="text-xs text-muted-foreground">
            Connect to live UNITYSUB Firestore records
          </p>
        </div>
      </div>

      {isUnverifiedBootstrapAdmin && (
        <div className="mb-5 rounded-md border border-border bg-muted/60 p-4 text-sm">
          <div className="flex items-start gap-2.5">
            <MailCheck className="mt-0.5 size-4 shrink-0 text-admin-warning" />
            <div className="space-y-2">
              <p className="font-medium text-foreground">
                Verify your admin email to view live records
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                Signed in as {user?.email}, but email verification is required by Firestore security
                rules. Click <strong>Sign in with Google</strong> below for instant verification, or
                send a verification email.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => void resendAdminVerification()}>
                  Send verification link
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void signOutAdmin()}>
                  Sign out
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Button
        type="button"
        className="w-full"
        disabled={signingIn}
        onClick={() => void signInWithGoogle()}
      >
        {signingIn ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ShieldCheck className="size-4" />
        )}
        Sign in with Google
      </Button>

      <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        <span>or email &amp; password</span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="adminEmail" className="text-xs font-medium text-muted-foreground">
            Admin email
          </label>
          <input
            id="adminEmail"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={BOOTSTRAP_ADMIN_EMAIL}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="adminPassword" className="text-xs font-medium text-muted-foreground">
            Password
          </label>
          <input
            id="adminPassword"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter password"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {authError && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {authError}
          </p>
        )}
        {authNotice && (
          <p role="status" className="text-xs font-medium text-primary">
            {authNotice}
          </p>
        )}

        <Button type="submit" variant="outline" className="w-full" disabled={signingIn}>
          {signingIn ? "Signing in…" : "Sign in with Email"}
        </Button>
      </form>
    </div>
  );
}

function AdminLayoutInner() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { user, isVerifiedAdmin, connectionError, signOutAdmin } = useAdminLive();

  return (
    <div className="admin-shell min-h-dvh bg-background font-sans text-foreground">
      {mobileOpen && (
        <div
          className="admin-overlay fixed inset-0 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 motion-reduce:transition-none",
          collapsed ? "w-20" : "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        <div className="flex h-20 shrink-0 items-center gap-3 border-b border-sidebar-border px-5">
          <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-white/40">
            <img
              src="/assets/aistudio/unitylogo_fed8b654.jpeg"
              alt="UNITYSUB"
              className="size-full scale-125 object-cover"
            />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-lg font-bold">UNITYSUB</p>
              <p className="text-xs text-sidebar-muted">Admin Panel</p>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="ml-auto shrink-0 lg:hidden"
          >
            <X />
          </Button>
        </div>
        <nav aria-label="Admin navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
          {adminSections.map((item) => {
            const active = item.slug
              ? pathname === `/admin/${item.slug}`
              : pathname === "/admin" || pathname === "/admin/";
            const classes = cn(
              "h-11 w-full justify-start gap-3 px-3 font-normal",
              active
                ? "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 hover:text-sidebar-primary-foreground"
                : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
              collapsed && "justify-center px-0",
            );
            return (
              <Button
                key={item.slug}
                variant="ghost"
                asChild
                className={classes}
                title={collapsed ? item.label : undefined}
                onClick={() => setMobileOpen(false)}
              >
                {item.slug ? (
                  <Link to="/admin/$section" params={{ section: item.slug }}>
                    <item.icon />
                    {!collapsed && item.label}
                  </Link>
                ) : (
                  <Link to="/admin">
                    <item.icon />
                    {!collapsed && item.label}
                  </Link>
                )}
              </Button>
            );
          })}
        </nav>
        <div className="space-y-2 border-t border-sidebar-border p-3">
          <Button
            variant="ghost"
            className="hidden w-full justify-start text-sidebar-muted lg:flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : undefined}
            onClick={() => setCollapsed(!collapsed)}
          >
            <ChevronLeft className={cn(collapsed && "rotate-180")} />
            {!collapsed && "Collapse"}
          </Button>
          <Button
            variant="ghost"
            className="w-full justify-start text-sidebar-muted"
            asChild
            title="Back to app"
          >
            <Link to="/">
              <ArrowLeft />
              {!collapsed && "Back to app"}
            </Link>
          </Button>
        </div>
      </aside>
      <div
        className={cn(
          "min-w-0 transition-[margin] duration-200 motion-reduce:transition-none",
          collapsed ? "lg:ml-20" : "lg:ml-64",
        )}
      >
        <header className="flex h-20 items-center justify-between gap-3 border-b border-border bg-card px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open menu"
              className="lg:hidden"
              onClick={() => {
                setCollapsed(false);
                setMobileOpen(true);
              }}
            >
              <Menu />
            </Button>
            <span className="truncate text-sm font-semibold">
              UNITYSUB <span className="font-normal text-muted-foreground">/ Administration</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isVerifiedAdmin ? (
              <>
                <span className="inline-flex max-w-[220px] items-center gap-2 truncate rounded-md border border-border px-2.5 py-1.5 text-xs text-foreground">
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      connectionError ? "bg-destructive" : "bg-primary",
                    )}
                  />
                  <span className="truncate">{user?.email || "Connected"}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void signOutAdmin()}
                  aria-label="Sign out of admin"
                >
                  <LogOut className="size-4" />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              </>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground">
                <span className="size-1.5 rounded-full bg-admin-warning" />
                Admin sign-in
              </span>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
          {isVerifiedAdmin ? <Outlet /> : <AdminSignInGate />}
        </main>
      </div>
    </div>
  );
}
