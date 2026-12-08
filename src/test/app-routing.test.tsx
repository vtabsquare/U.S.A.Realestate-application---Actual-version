import fs from "node:fs";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  const expectedRoutes = [
    "/",
    "/register",
    "/overview",
    "/login",
    "/verify-email",
    "/forgot-password",
    "/reset-password",
    "/dashboard",
    "/onboarding/identity",
    "/onboarding/buyer",
    "/onboarding/seller",
    "/onboarding/location",
    "/properties",
    "/properties/10000000-0000-4000-8000-000000000001",
    "/profile",
    "/admin",
  ];

  it("matches all marketplace, onboarding, and admin routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    for (const url of expectedRoutes) {
      const matches = router.matchRoutes(url);
      expect(matches.at(-1)?.routeId, `Route ${url} should match`).not.toBe(rootRouteId);
    }
  });
});

describe("Android PWA configuration", () => {
  it("provides a valid standalone web manifest and safe service worker", () => {
    const manifestPath = path.resolve(process.cwd(), "public/manifest.webmanifest");
    const swPath = path.resolve(process.cwd(), "public/sw.js");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      display?: string;
      icons?: Array<{ src: string; sizes: string }>;
    };
    const swContent = fs.readFileSync(swPath, "utf8");

    expect(manifest.display).toBe("standalone");
    expect(manifest.icons?.length).toBeGreaterThanOrEqual(2);
    expect(swContent).toContain("identity-documents");
    expect(swContent).toContain("/offline.html");
  });
});
