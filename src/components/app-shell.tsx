import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  Building2,
  ClipboardList,
  Download,
  LayoutDashboard,
  Lock,
  LogOut,
  ShieldCheck,
  UserCircle,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { IdentityStatusBadge } from "@/components/status-badge";
import { PageFade } from "@/components/motion-primitives";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function AppShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  children: ReactNode;
}) {
  const {
    user,
    profile,
    identitySubmission,
    isAdmin,
    isBuyerCapable,
    unlocked,
    signOut,
    configured,
  } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedNotice, setInstalledNotice] = useState(false);

  useEffect(() => {
    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    }
    function handleAppInstalled() {
      setInstallPrompt(null);
      setInstalledNotice(true);
    }
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  async function triggerInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result.outcome === "accepted") {
      setInstallPrompt(null);
    }
  }

  async function handleSignOut() {
    await signOut();
    await navigate({ to: "/login" });
  }

  const navItems = isAdmin
    ? [
        { to: "/admin", label: "Admin", icon: ShieldCheck },
        { to: "/properties", label: "Properties", icon: Building2 },
        { to: "/profile", label: "Profile", icon: UserCircle },
      ]
    : [
        { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
        ...(isBuyerCapable ? [{ to: "/properties", label: "Properties", icon: Building2 }] : []),
        { to: "/profile", label: "Profile", icon: UserCircle },
      ];

  return (
    <div className="min-h-screen bg-background text-foreground pb-20 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-card/90 shadow-2xs backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Back to landing page"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Home</span>
            </Link>
            <Link
              to="/"
              className="text-lg font-bold tracking-tight text-primary"
            >
              OpenBid
            </Link>
            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
              {!isAdmin && (
                <Link
                  to="/dashboard"
                  className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    pathname === "/dashboard"
                      ? "bg-secondary text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Dashboard
                </Link>
              )}
              {(isBuyerCapable || isAdmin) && (
                <Link
                  to="/properties"
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    !isAdmin && !unlocked.properties
                      ? "text-muted-foreground/55"
                      : pathname.startsWith("/properties")
                        ? "bg-secondary text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {!isAdmin && !unlocked.properties && <Lock className="h-3.5 w-3.5" />}
                  Properties
                </Link>
              )}
              {isAdmin && (
                <Link
                  to="/admin"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                    pathname.startsWith("/admin")
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-blue text-primary hover:bg-accent"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  Admin Review
                </Link>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={triggerInstall}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-primary/30 bg-surface-blue px-3 py-1.5 text-xs font-semibold text-primary hover:bg-accent"
              >
                <Download className="h-3.5 w-3.5" />
                Install App
              </button>
            )}
            {profile && !isAdmin && (
              <div className="hidden items-center gap-2 sm:flex">
                <IdentityStatusBadge status={identitySubmission?.status ?? "not_started"} />
              </div>
            )}
            <Link
              to="/profile"
              className="hidden min-h-[38px] items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted md:inline-flex"
            >
              <UserCircle className="h-4 w-4" />
              {profile?.full_legal_name?.split(" ")[0] || "Profile"}
            </Link>
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            ) : (
              <Link
                to="/login"
                className="inline-flex min-h-[38px] items-center rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      {!configured && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <div className="mx-auto max-w-6xl">
            <strong>Supabase setup required:</strong> Add{" "}
            <code className="font-mono">VITE_SUPABASE_URL</code> and{" "}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{" "}
            <code className="font-mono">.env</code> and run the SQL scripts in{" "}
            <code className="font-mono">database/</code> to enable live authentication and storage.
          </div>
        </div>
      )}

      {installedNotice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          <div className="mx-auto max-w-6xl">
            OpenBid has been installed on your device. Launch it anytime from your home screen.
          </div>
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 md:py-8">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">
              {title}
            </h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2 md:hidden">
            {profile && !isAdmin && (
              <IdentityStatusBadge status={identitySubmission?.status ?? "not_started"} />
            )}
          </div>
        </div>
        <PageFade>{children}</PageFade>
      </main>

      {/* Mobile Bottom Navigation Bar (Android PWA friendly, >=44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-border bg-card/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.to ||
            (item.to !== "/dashboard" && pathname.startsWith(item.to));
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex min-h-[54px] min-w-[56px] flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-semibold ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
        {!isBuyerCapable && !isAdmin && (
          <Link
            to="/onboarding/seller"
            className={`flex min-h-[54px] min-w-[56px] flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-semibold ${
              pathname.startsWith("/onboarding/seller")
                ? "text-primary"
                : "text-muted-foreground"
            }`}
          >
            <ClipboardList className="h-5 w-5" />
            <span className="truncate">Seller</span>
          </Link>
        )}
      </nav>
    </div>
  );
}
