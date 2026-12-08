import { describe, expect, it } from "vitest";

import {
  filterAndRankProperties,
  haversineMiles,
  isPropertyInEnrolledState,
  restrictPropertiesToState,
} from "@/lib/property-matching";
import type { AuctionProperty, BuyerPropertyPreferences, UserLocation } from "@/types/database";

const demoProps: AuctionProperty[] = [
  {
    id: "p1",
    title: "Austin Demo Home",
    is_demo: true,
    source_label: "DEMO DATA",
    address_line: "100 Sample St",
    city: "Austin",
    state_code: "TX",
    zip_code: "78704",
    latitude: 30.25,
    longitude: -97.75,
    property_type: "Single-family home",
    auction_status: "active",
    starting_bid_usd: 250000,
    auction_date: "2026-12-20T12:00:00Z",
    bedrooms: 3,
    bathrooms: 2,
    sqft: 1800,
    condition: "Minor repairs",
    summary: "Demo",
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "p2",
    title: "Chicago Demo Warehouse",
    is_demo: true,
    source_label: "DEMO DATA",
    address_line: "200 Sample Ave",
    city: "Chicago",
    state_code: "IL",
    zip_code: "60616",
    latitude: 41.85,
    longitude: -87.62,
    property_type: "Industrial",
    auction_status: "scheduled",
    starting_bid_usd: 800000,
    auction_date: "2027-01-15T12:00:00Z",
    bedrooms: null,
    bathrooms: null,
    sqft: 12000,
    condition: "Renovation needed",
    summary: "Demo",
    created_at: "2026-12-01T00:00:00Z",
  },
];

const austinLoc: UserLocation = {
  user_id: "u1",
  entry_mode: "manual",
  location_label: "Austin, TX",
  state_code: "TX",
  city: "Austin",
  zip_code: "78704",
  latitude: 30.2672,
  longitude: -97.7431,
  radius_miles: 25,
  location_confirmed: true,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const prefs: BuyerPropertyPreferences = {
  user_id: "u1",
  property_types: ["Single-family home"],
  min_budget_usd: 200000,
  max_budget_usd: 350000,
  acceptable_conditions: ["Minor repairs"],
  bedrooms_preference: "3",
  bathrooms_preference: "2",
  size_preference: "No preference",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

describe("property matching and distance calculations", () => {
  it("computes haversine distance in miles", () => {
    const miles = haversineMiles(30.2672, -97.7431, 30.25, -97.75);
    expect(miles).not.toBeNull();
    expect(miles!).toBeLessThan(5);
  });

  it("enforces strict radius filter when enabled and ranks preferred properties first", () => {
    const strict = filterAndRankProperties(demoProps, {
      location: austinLoc,
      preferences: prefs,
      filters: {
        searchQuery: "",
        stateCode: "ALL",
        propertyType: "ALL",
        auctionStatus: "ALL",
        maxBidUsd: null,
        radiusMilesOverride: null,
        enforceRadiusFilter: true,
      },
      sortBy: "relevance",
    });

    expect(strict).toHaveLength(1);
    expect(strict[0]?.property.id).toBe("p1");
    expect(strict[0]?.matchReasons).toContain("Preferred property type");
  });

  it("sorts by price ascending when requested", () => {
    const sorted = filterAndRankProperties(demoProps, {
      location: austinLoc,
      preferences: null,
      filters: {
        searchQuery: "",
        stateCode: "ALL",
        propertyType: "ALL",
        auctionStatus: "ALL",
        maxBidUsd: null,
        radiusMilesOverride: null,
        enforceRadiusFilter: false,
      },
      sortBy: "price_asc",
    });

    expect(sorted.map((r) => r.property.id)).toEqual(["p1", "p2"]);
  });
});

describe("enrolled US state scoping", () => {
  it("returns only properties in the enrolled state for non-admin users", () => {
    const scoped = restrictPropertiesToState(demoProps, "TX");
    expect(scoped.map((p) => p.id)).toEqual(["p1"]);
    expect(restrictPropertiesToState(demoProps, "il").map((p) => p.id)).toEqual(["p2"]);
  });

  it("returns an empty list when the enrolled state has no listings", () => {
    expect(restrictPropertiesToState(demoProps, "WY")).toEqual([]);
  });

  it("leaves listings unrestricted when no state is enforced (admins)", () => {
    expect(restrictPropertiesToState(demoProps, null)).toHaveLength(2);
  });

  it("keeps state scoping even when the UI filter asks for all states", () => {
    const matched = filterAndRankProperties(restrictPropertiesToState(demoProps, "IL"), {
      location: null,
      preferences: null,
      filters: {
        searchQuery: "",
        stateCode: "ALL",
        propertyType: "ALL",
        auctionStatus: "ALL",
        maxBidUsd: null,
        radiusMilesOverride: null,
        enforceRadiusFilter: false,
      },
      sortBy: "relevance",
    });
    expect(matched.map((m) => m.property.id)).toEqual(["p2"]);
  });

  it("checks single-property access for the detail page", () => {
    const austin = demoProps[0]!;
    expect(isPropertyInEnrolledState(austin, "TX")).toBe(true);
    expect(isPropertyInEnrolledState(austin, "IL")).toBe(false);
    expect(isPropertyInEnrolledState(austin, null)).toBe(true);
  });
});
