import { describe, expect, it } from "vitest";
import { resolveAppShellAuthMode, shouldShowSignOut } from "./AppShell";

describe("AppShell auth mode & sign-out visibility", () => {
  it("hides Cloudflare Access sign-out while loading and in demo mode", () => {
    expect(shouldShowSignOut("loading")).toBe(false);
    expect(resolveAppShellAuthMode({ demoMode: true })).toBe("demo");
    expect(shouldShowSignOut("demo")).toBe(false);
  });

  it("shows Cloudflare Access sign-out only in production access mode", () => {
    expect(resolveAppShellAuthMode({ demoMode: false })).toBe("access");
    expect(resolveAppShellAuthMode({})).toBe("access");
    expect(shouldShowSignOut("access")).toBe(true);
  });
});
