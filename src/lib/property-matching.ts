import type {
  AuctionProperty,
  BuyerPropertyPreferences,
  UserLocation,
} from "@/types/database";

export interface PropertySearchFilters {
  searchQuery: string;
  stateCode: string;
  propertyType: string;
  auctionStatus: string;
  maxBidUsd: number | null;
  radiusMilesOverride: number | null;
  enforceRadiusFilter: boolean;
}

export type PropertySortBy =
  | "relevance"
  | "distance_asc"
  | "price_asc"
  | "price_desc"
  | "auction_date_asc";

export interface MatchedProperty {
  property: AuctionProperty;
  distanceMiles: number | null;
  matchScore: number;
  matchReasons: string[];
}

export function haversineMiles(
  lat1: number | null,
  lon1: number | null,
  lat2: number | null,
  lon2: number | null,
): number | null {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 3958.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.asin(Math.sqrt(a));
  return Math.round(r * c * 10) / 10;
}

/**
 * Restricts listings to a single enrolled US state. Pass `null` (e.g. for admins)
 * to return every property unchanged.
 */
export function restrictPropertiesToState(
  properties: AuctionProperty[],
  enrolledStateCode: string | null,
): AuctionProperty[] {
  if (!enrolledStateCode) return properties;
  const code = enrolledStateCode.trim().toUpperCase();
  return properties.filter((p) => (p.state_code ?? "").trim().toUpperCase() === code);
}

/** True when a property is visible to an account enrolled in `enrolledStateCode` (null = unrestricted). */
export function isPropertyInEnrolledState(
  property: Pick<AuctionProperty, "state_code">,
  enrolledStateCode: string | null,
): boolean {
  if (!enrolledStateCode) return true;
  return (
    (property.state_code ?? "").trim().toUpperCase() === enrolledStateCode.trim().toUpperCase()
  );
}

export function filterAndRankProperties(
  properties: AuctionProperty[],
  options: {
    location: UserLocation | null;
    preferences: BuyerPropertyPreferences | null;
    filters: PropertySearchFilters;
    sortBy: PropertySortBy;
  },
): MatchedProperty[] {
  const { location, preferences, filters, sortBy } = options;
  const activeRadius = filters.radiusMilesOverride ?? location?.radius_miles ?? null;
  const query = filters.searchQuery.trim().toLowerCase();

  const results: MatchedProperty[] = [];

  for (const prop of properties) {
    const distanceMiles = location
      ? haversineMiles(location.latitude, location.longitude, prop.latitude, prop.longitude)
      : null;

    // Strict filters
    if (query) {
      const hay =
        `${prop.title} ${prop.address_line} ${prop.city} ${prop.state_code} ${prop.zip_code} ${prop.property_type}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    if (filters.stateCode && filters.stateCode !== "ALL" && prop.state_code !== filters.stateCode) {
      continue;
    }

    if (
      filters.propertyType &&
      filters.propertyType !== "ALL" &&
      prop.property_type !== filters.propertyType
    ) {
      continue;
    }

    if (
      filters.auctionStatus &&
      filters.auctionStatus !== "ALL" &&
      prop.auction_status !== filters.auctionStatus
    ) {
      continue;
    }

    if (
      filters.maxBidUsd != null &&
      prop.starting_bid_usd != null &&
      prop.starting_bid_usd > filters.maxBidUsd
    ) {
      continue;
    }

    if (
      filters.enforceRadiusFilter &&
      activeRadius != null &&
      distanceMiles != null &&
      distanceMiles > activeRadius
    ) {
      continue;
    }

    // Ranking score (soft preferences)
    let score = 0;
    const matchReasons: string[] = [];

    if (distanceMiles != null && activeRadius != null && distanceMiles <= activeRadius) {
      score += 40;
      matchReasons.push(`Within ${activeRadius} mi`);
    } else if (location && prop.state_code === location.state_code) {
      score += 20;
      matchReasons.push(`In ${location.state_code}`);
    }

    if (preferences) {
      if (preferences.property_types.includes(prop.property_type)) {
        score += 25;
        matchReasons.push("Preferred property type");
      }

      if (
        prop.starting_bid_usd != null &&
        preferences.min_budget_usd != null &&
        preferences.max_budget_usd != null &&
        prop.starting_bid_usd >= preferences.min_budget_usd &&
        prop.starting_bid_usd <= preferences.max_budget_usd
      ) {
        score += 20;
        matchReasons.push("Within USD budget");
      }

      if (
        prop.condition &&
        (preferences.acceptable_conditions.includes("No preference") ||
          preferences.acceptable_conditions.includes(prop.condition))
      ) {
        score += 10;
      }

      if (
        prop.bedrooms != null &&
        preferences.bedrooms_preference !== "No preference"
      ) {
        const minBeds =
          preferences.bedrooms_preference === "Studio"
            ? 0
            : Number.parseInt(preferences.bedrooms_preference, 10);
        if (Number.isFinite(minBeds) && prop.bedrooms >= minBeds) {
          score += 5;
        }
      }
    }

    results.push({
      property: prop,
      distanceMiles,
      matchScore: score,
      matchReasons,
    });
  }

  results.sort((a, b) => {
    if (sortBy === "distance_asc") {
      if (a.distanceMiles == null && b.distanceMiles == null) return 0;
      if (a.distanceMiles == null) return 1;
      if (b.distanceMiles == null) return -1;
      return a.distanceMiles - b.distanceMiles;
    }
    if (sortBy === "price_asc") {
      const pa = a.property.starting_bid_usd ?? Number.MAX_SAFE_INTEGER;
      const pb = b.property.starting_bid_usd ?? Number.MAX_SAFE_INTEGER;
      return pa - pb;
    }
    if (sortBy === "price_desc") {
      const pa = a.property.starting_bid_usd ?? -1;
      const pb = b.property.starting_bid_usd ?? -1;
      return pb - pa;
    }
    if (sortBy === "auction_date_asc") {
      const da = a.property.auction_date
        ? Date.parse(a.property.auction_date)
        : Number.MAX_SAFE_INTEGER;
      const db = b.property.auction_date
        ? Date.parse(b.property.auction_date)
        : Number.MAX_SAFE_INTEGER;
      return da - db;
    }
    // relevance
    if (b.matchScore !== a.matchScore) {
      return b.matchScore - a.matchScore;
    }
    if (a.distanceMiles != null && b.distanceMiles != null) {
      return a.distanceMiles - b.distanceMiles;
    }
    return 0;
  });

  return results;
}
