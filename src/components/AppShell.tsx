"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useEffect, useState } from "react";
import { cloudIdentity, setDemoRole, type DemoRole } from "@/lib/cloud-client";
import { useI18n } from "@/lib/i18n";

export type AppShellAuthMode = "loading" | "access" | "demo";

export function resolveAppShellAuthMode(identity: { demoMode?: boolean }): AppShellAuthMode {
  return identity.demoMode ? "demo" : "access";
}

export function shouldShowSignOut(authMode: AppShellAuthMode): boolean {
  return authMode === "access";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang, setLang, tr } = useI18n();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [authMode, setAuthMode] = useState<AppShellAuthMode>("loading");
  const [demoRole, setDemoRoleState] = useState<DemoRole | null>(null);

  useEffect(() => {
    let active = true;
    cloudIdentity()
      .then((id) => {
        if (!active) return;
        const nextMode = resolveAppShellAuthMode(id);
        setAuthMode(nextMode);
        if (nextMode === "demo") {
          setDemoRoleState(id.role);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function handleSwitchDemoRole(nextRole: DemoRole) {
    if (nextRole === demoRole) return;
    setDemoRole(nextRole);
    setDemoRoleState(nextRole);
    window.location.reload();
  }

  // Tactile ripple feedback on .btn-wave elements
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const target = (e.target as HTMLElement | null)?.closest(".btn-wave") as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2.2;
      const ripple = document.createElement("span");
      ripple.className = "ripple-wave";
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 560);
    }
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, []);

  useEffect(() => {
    if (!confirmSignOut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmSignOut(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmSignOut]);

  const navItems = [
    {
      href: "/dashboard",
      label: tr("nav.overview"),
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
        </svg>
      ),
    },
    {
      href: "/",
      label: tr("nav.dailySheet"),
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      href: "/expenses",
      label: tr("nav.expenses"),
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      href: "/close",
      label: tr("nav.close"),
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="min-h-dvh bg-canvas text-ink-primary flex flex-col items-center">
      <div className="w-full max-w-xl min-h-dvh bg-canvas flex flex-col relative sm:border-x sm:border-line">
        <header className="sticky top-0 z-30 bg-card/95 backdrop-blur-sm border-b border-line px-3.5 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 min-h-[38px] select-none">
            <span className="text-2xl leading-none" role="img" aria-label="broccoli">
              🥦
            </span>
            <span className="font-extrabold text-lg text-ink-primary tracking-tight">Bokli</span>
            {lang === "zh" && (
              <span className="text-sm font-bold text-brand tracking-wide">簿里</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-subtle border border-line rounded-lg p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => setLang("zh")}
                aria-label="切换到中文"
                className={`min-h-[36px] min-w-[44px] px-2.5 py-1 rounded-md btn-wave transition-all ${
                  lang === "zh" ? "bg-card text-brand font-bold shadow-sm" : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setLang("en")}
                aria-label="Switch to English"
                className={`min-h-[36px] min-w-[44px] px-2.5 py-1 rounded-md btn-wave transition-all ${
                  lang === "en" ? "bg-card text-brand font-bold shadow-sm" : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                EN
              </button>
            </div>

            {shouldShowSignOut(authMode) && (
              <button
                type="button"
                onClick={() => setConfirmSignOut(true)}
                aria-label={tr("app.signOut")}
                title={tr("app.signOut")}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-line hover:bg-subtle btn-wave text-ink-muted hover:text-ink-primary flex items-center justify-center"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l3 3m0 0l-3 3m3-3H2.25" />
                </svg>
              </button>
            )}
          </div>
        </header>

        {demoRole !== null && (
          <div
            role="region"
            aria-label="Demo Mode Role Switcher"
            className="bg-brand-light/55 border-b border-brand/20 px-3.5 py-1.5 flex items-center justify-between gap-2 text-xs"
          >
            <span className="font-bold text-brand-dark">Demo</span>
            <div className="flex items-center bg-card/90 border border-brand/25 rounded-full p-0.5">
              {(["Operator", "Admin"] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleSwitchDemoRole(role)}
                  aria-pressed={demoRole === role}
                  className={`px-2.5 py-0.5 rounded-full font-bold transition-colors ${
                    demoRole === role
                      ? "bg-brand text-white"
                      : "text-ink-secondary hover:text-ink-primary"
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>
        )}

        <main className="flex-1 px-3.5 py-4 pb-24">{children}</main>

        <nav
          aria-label="Bottom Navigation"
          className="fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-sm border-t border-line"
        >
          <div className="max-w-xl mx-auto flex items-center justify-around h-16 px-1">
            {navItems.map((item) => {
              const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex-1 flex flex-col items-center justify-center h-full transition-colors ${
                    isActive ? "text-brand font-bold" : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  {item.icon}
                  <span className="text-xs mt-0.5">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>

      {shouldShowSignOut(authMode) && confirmSignOut && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="signout-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmSignOut(false);
          }}
        >
          <div className="w-full max-w-xs bg-card rounded-2xl p-5 shadow-xl border border-line space-y-4">
            <h3 id="signout-dialog-title" className="text-base font-bold text-ink-primary">
              {tr("app.confirmSignOut")}
            </h3>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSignOut(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-line hover:bg-subtle btn-wave text-ink-secondary font-semibold text-sm"
              >
                {tr("common.cancel")}
              </button>
              <button
                type="button"
                onClick={() => window.location.assign("/cdn-cgi/access/logout")}
                className="flex-1 min-h-[48px] rounded-xl bg-loss hover:bg-loss/90 btn-wave text-white font-bold text-sm"
              >
                {tr("app.signOut")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
