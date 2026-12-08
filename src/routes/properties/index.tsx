import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { ArrowUpRight, List, Lock, Map as MapIcon, MapPin, Search } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { IdentityStatusBadge } from "@/components/status-badge";
import { useAuth } from "@/lib/auth-context";
import { BUYER_PROPERTY_TYPES } from "@/lib/marketplace-schemas";
import { normalizeUsStateCode } from "@/lib/auth-form-schemas";
import {
  filterAndRankProperties,
  restrictPropertiesToState,
  type PropertySortBy,
} from "@/lib/property-matching";
import { getSupabaseClient } from "@/lib/supabase";
import { US_STATES } from "@/lib/us-states";
import type {
  AuctionProperty,
  BuyerPropertyPreferences,
  UserLocation,
} from "@/types/database";

export const Route = createFileRoute("/properties/")({
  head: () => ({
    meta: [{ title: "Auction Property Discovery | OpenBid" }],
  }),
  component: PropertiesPage,
});

function PropertiesPage() {
  return (
    <AuthGuard
      title="Auction Property Discovery"
      subtitle="Browse matching US auction properties based on your saved location and buyer criteria."
      requiredStage="properties"
    >
      <PropertiesContent />
    </AuthGuard>
  );
}

function PropertiesContent() {
  const {
    user,
    profile,
    isAdmin,
    canBrowseProperties,
    identitySubmission,
    requireVerifiedIdForBrowsing,
  } = useAuth();

  // Non-admin Buyers/Sellers only see listings in the US state they enrolled in at registration.
  const enrolledStateCode = normalizeUsStateCode(profile?.preferences?.state_code);
  const stateLocked = !isAdmin && enrolledStateCode != null;
  const enrolledStateName =
    US_STATES.find((st) => st.code === enrolledStateCode)?.name ?? enrolledStateCode ?? "";

  const [properties, setProperties] = useState<AuctionProperty[]>([]);
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [preferences, setPreferences] = useState<BuyerPropertyPreferences | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState("");

  // UI filters & view mode
  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [selectedMapPropertyId, setSelectedMapPropertyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [stateCode, setStateCode] = useState("ALL");
  const [propertyType, setPropertyType] = useState("ALL");
  const [auctionStatus, setAuctionStatus] = useState("ALL");
  const [maxBidInput, setMaxBidInput] = useState("");
  const [enforceRadiusFilter, setEnforceRadiusFilter] = useState(false);
  const [sortBy, setSortBy] = useState<PropertySortBy>("relevance");

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !user || !canBrowseProperties) {
      setLoadingData(false);
      return;
    }

    setLoadingData(true);
    setLoadError("");

    Promise.all([
      supabase
        .from("auction_properties")
        .select("*, property_images(*)")
        .order("created_at", { ascending: true }),
      supabase.from("user_locations").select("*").eq("user_id", user.id).maybeSingle(),
      supabase
        .from("buyer_property_preferences")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),
    ])
      .then(([propRes, locRes, prefRes]) => {
        if (propRes.error) {
          setLoadError(propRes.error.message);
        }
        setProperties((propRes.data as AuctionProperty[] | null) ?? []);
        setLocation((locRes.data as UserLocation | null) ?? null);
        setPreferences((prefRes.data as BuyerPropertyPreferences | null) ?? null);
        setLoadingData(false);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "Failed to load properties.");
        setLoadingData(false);
      });
  }, [user, canBrowseProperties]);

  useEffect(() => {
    if (stateLocked && enrolledStateCode) {
      setStateCode(enrolledStateCode);
    }
  }, [stateLocked, enrolledStateCode]);

  const scopedProperties = useMemo(
    () => restrictPropertiesToState(properties, stateLocked ? enrolledStateCode : null),
    [properties, stateLocked, enrolledStateCode],
  );

  const matched = useMemo(() => {
    const maxBidNum = maxBidInput.trim() ? Number(maxBidInput) : null;
    return filterAndRankProperties(scopedProperties, {
      location,
      preferences,
      filters: {
        searchQuery,
        stateCode: stateLocked && enrolledStateCode ? enrolledStateCode : stateCode,
        propertyType,
        auctionStatus,
        maxBidUsd: maxBidNum != null && Number.isFinite(maxBidNum) ? maxBidNum : null,
        radiusMilesOverride: null,
        enforceRadiusFilter,
      },
      sortBy,
    });
  }, [
    scopedProperties,
    stateLocked,
    enrolledStateCode,
    location,
    preferences,
    searchQuery,
    stateCode,
    propertyType,
    auctionStatus,
    maxBidInput,
    enforceRadiusFilter,
    sortBy,
  ]);

  if (!canBrowseProperties) {
    const status = identitySubmission?.status ?? "not_started";
    return (
      <div className="rounded-2xl border border-border bg-card p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <Lock className="h-6 w-6 text-amber-600" />
          <h2 className="text-lg font-semibold">Property Discovery Restricted</h2>
          <IdentityStatusBadge status={status} />
        </div>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          {requireVerifiedIdForBrowsing
            ? "Under our current identity access policy, property inventory is restricted until an authorized admin reviews and verifies your US government ID."
            : "Property discovery is available only to Buyer and Both accounts."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            to="/onboarding/identity"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            {status === "not_started" || status === "needs_resubmission"
              ? "Complete ID Verification"
              : "View Verification Status"}
          </Link>
          <Link
            to="/onboarding/buyer"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
          >
            Update Buyer Criteria
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-surface-blue px-4 py-3.5 text-xs text-primary">
        <div>
          <strong>DEMO INVENTORY:</strong> Properties below are clearly labelled demonstration
          samples until an approved live inventory feed is connected. No live bidding is active.
        </div>
        {location && (
          <Link to="/onboarding/location" className="font-bold underline">
            Area: {location.location_label} ({location.radius_miles} mi)
          </Link>
        )}
      </div>

      {stateLocked && enrolledStateCode && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-xs text-teal-900"
          role="status"
        >
          <MapPin className="h-4 w-4" />
          <span>
            Showing properties in your enrolled state:{" "}
            <strong className="rounded-full bg-teal-100 px-2 py-0.5 font-bold">
              {enrolledStateName} ({enrolledStateCode})
            </strong>
          </span>
        </div>
      )}

      {/* Fast Zillow-inspired Filter Bar */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              className="form-input pl-9"
              placeholder="Search city, ZIP, address..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {stateLocked && enrolledStateCode ? (
            <select
              aria-label="Filter by state (locked to your enrolled state)"
              className="form-input"
              value={enrolledStateCode}
              disabled
              title="Your account can only browse properties in its enrolled state."
            >
              <option value={enrolledStateCode}>
                {enrolledStateName} ({enrolledStateCode})
              </option>
            </select>
          ) : (
            <select
              aria-label="Filter by state"
              className="form-input"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
            >
              <option value="ALL">All US States</option>
              {US_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter by property type"
            className="form-input"
            value={propertyType}
            onChange={(e) => setPropertyType(e.target.value)}
          >
            <option value="ALL">All Property Types</option>
            {BUYER_PROPERTY_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort properties"
            className="form-input"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as PropertySortBy)}
          >
            <option value="relevance">Sort: Best Match</option>
            <option value="distance_asc">Sort: Nearest Distance</option>
            <option value="price_asc">Sort: Lowest Bid</option>
            <option value="price_desc">Sort: Highest Bid</option>
            <option value="auction_date_asc">Sort: Soonest Auction</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by auction status"
              className="h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold"
              value={auctionStatus}
              onChange={(e) => setAuctionStatus(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="active">Active</option>
              <option value="upcoming">Upcoming</option>
              <option value="scheduled">Scheduled</option>
            </select>

            <input
              type="number"
              min={0}
              step={25000}
              placeholder="Max bid (USD)"
              value={maxBidInput}
              onChange={(e) => setMaxBidInput(e.target.value)}
              className="h-9 w-36 rounded-lg border border-border bg-background px-3 text-xs"
            />

            {location && (
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={enforceRadiusFilter}
                  onChange={(e) => setEnforceRadiusFilter(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Strict {location.radius_miles}-mile radius filter
              </label>
            )}
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-border p-1">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              <List className="h-4 w-4" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode("map")}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                viewMode === "map" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              <MapIcon className="h-4 w-4" />
              Map
            </button>
          </div>
        </div>
      </section>

      {loadError && <div className="form-message form-message-error">{loadError}</div>}

      {loadingData ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <div className="h-80 animate-pulse rounded-2xl bg-muted" />
          <div className="h-80 animate-pulse rounded-2xl bg-muted" />
          <div className="h-80 animate-pulse rounded-2xl bg-muted" />
        </div>
      ) : stateLocked && scopedProperties.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <p className="font-display text-2xl font-semibold">
            No listings in {enrolledStateName} yet
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account is enrolled in {enrolledStateName} ({enrolledStateCode}), and there are
            currently no auction listings in that state. New properties will appear here as soon
            as they are published.
          </p>
        </div>
      ) : matched.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <p className="font-display text-2xl font-semibold">No matching demo properties found</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Try widening your radius, clearing filters, or turning off the strict radius filter.
          </p>
        </div>
      ) : viewMode === "map" ? (
        <UsDemoPropertyMap
          matched={matched}
          userLocation={location}
          selectedId={selectedMapPropertyId ?? matched[0]?.property.id ?? null}
          onSelect={setSelectedMapPropertyId}
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {matched.map(({ property, distanceMiles, matchReasons }, idx) => {
            const thumb =
              property.property_images?.[0]?.image_url || "/demo-properties/single-family.svg";
            return (
              <motion.article
                key={property.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, delay: Math.min(idx * 0.04, 0.24), ease: "easeOut" }}
                className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
              >
                <div className="relative h-48 overflow-hidden bg-surface-soft">
                  <img
                    src={thumb}
                    alt={property.property_images?.[0]?.alt_text || property.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <span className="absolute left-3 top-3 rounded-full bg-primary/95 px-2.5 py-0.5 text-[11px] font-bold text-primary-foreground backdrop-blur">
                    {property.source_label || "DEMO DATA"}
                  </span>
                  <span className="absolute right-3 top-3 rounded-full bg-card/95 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-foreground backdrop-blur">
                    {property.auction_status}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="font-medium uppercase tracking-wider">
                        {property.property_type}
                      </span>
                      {distanceMiles != null && (
                        <span className="inline-flex items-center gap-1 font-semibold text-primary">
                          <MapPin className="h-3.5 w-3.5" />
                          {distanceMiles} mi away
                        </span>
                      )}
                    </div>
                    <h3 className="font-display mt-1.5 text-xl font-semibold leading-snug text-foreground">
                      {property.title}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {property.address_line}, {property.city}, {property.state_code}{" "}
                      {property.zip_code}
                    </p>

                    <dl className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl bg-surface-soft p-3.5 text-xs">
                      <div>
                        <dt className="text-muted-foreground">Starting Bid</dt>
                        <dd className="mt-0.5 font-bold text-foreground">
                          {property.starting_bid_usd != null
                            ? `$${property.starting_bid_usd.toLocaleString()}`
                            : "Not provided"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Auction Date</dt>
                        <dd className="mt-0.5 font-semibold text-foreground">
                          {property.auction_date
                            ? new Date(property.auction_date).toLocaleDateString()
                            : "Not provided"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Beds / Baths</dt>
                        <dd className="mt-0.5 font-semibold text-foreground">
                          {property.bedrooms != null || property.bathrooms != null
                            ? `${property.bedrooms ?? "—"} bd / ${property.bathrooms ?? "—"} ba`
                            : "Not provided"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Size</dt>
                        <dd className="mt-0.5 font-semibold text-foreground">
                          {property.sqft != null
                            ? `${property.sqft.toLocaleString()} sq ft`
                            : "Not provided"}
                        </dd>
                      </div>
                    </dl>

                    {matchReasons.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {matchReasons.map((r) => (
                          <span
                            key={r}
                            className="rounded-md bg-surface-blue px-2 py-0.5 text-[11px] font-semibold text-primary"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <Link
                    to="/properties/$propertyId"
                    params={{ propertyId: property.id }}
                    className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border text-xs font-semibold transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground"
                  >
                    Explore Residence
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function UsDemoPropertyMap({
  matched,
  userLocation,
  selectedId,
  onSelect,
}: {
  matched: ReturnType<typeof filterAndRankProperties>;
  userLocation: UserLocation | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const hasExternalMapsKey = Boolean(
    (import.meta.env["VITE_MAPS_PROVIDER_KEY"] as string | undefined)?.trim(),
  );

  function project(lat: number | null, lng: number | null): { x: number; y: number } | null {
    if (lat == null || lng == null) return null;
    const x = ((lng - -125) / (-66 - -125)) * 740 + 30;
    const y = ((50 - lat) / (50 - 24)) * 380 + 30;
    return { x: Math.max(20, Math.min(780, x)), y: Math.max(20, Math.min(420, y)) };
  }

  const userPt = userLocation ? project(userLocation.latitude, userLocation.longitude) : null;
  const activeMatch = matched.find((m) => m.property.id === selectedId) ?? matched[0] ?? null;

  return (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl font-semibold">Interactive US Discovery Map</h2>
          <p className="text-xs text-muted-foreground">
            {hasExternalMapsKey
              ? "Map provider configured."
              : "Tap any pin or card to inspect matching DEMO properties. Configure VITE_MAPS_PROVIDER_KEY for street tiles."}
          </p>
        </div>
        <span className="rounded-full bg-surface-blue px-3 py-1 text-xs font-semibold text-primary">
          {matched.length} properties plotted
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <div className="overflow-hidden rounded-2xl border border-border bg-surface-soft">
          <svg
            viewBox="0 0 800 440"
            className="h-auto w-full"
            role="img"
            aria-label="US Property Map"
          >
            <rect width="800" height="440" fill="#f1f6fc" />
            <g stroke="#dce6f2" strokeWidth="1">
              {[100, 200, 300, 400, 500, 600, 700].map((x) => (
                <line key={x} x1={x} y1="0" x2={x} y2="440" />
              ))}
              {[80, 160, 240, 320, 400].map((y) => (
                <line key={y} x1="0" y1={y} x2="800" y2={y} />
              ))}
            </g>

            {userPt && (
              <g>
                <circle
                  cx={userPt.x}
                  cy={userPt.y}
                  r={Math.min(110, Math.max(18, (userLocation?.radius_miles ?? 25) * 0.45))}
                  fill="rgba(29,53,87,0.08)"
                  stroke="#1d3557"
                  strokeDasharray="4 4"
                />
                <circle cx={userPt.x} cy={userPt.y} r="6" fill="#0f766e" />
                <text
                  x={userPt.x + 10}
                  y={userPt.y + 4}
                  fontSize="11"
                  fontWeight="700"
                  fill="#0f766e"
                >
                  Your Area
                </text>
              </g>
            )}

            {matched.map(({ property }) => {
              const pt = project(property.latitude, property.longitude);
              if (!pt) return null;
              const isSelected = activeMatch?.property.id === property.id;
              return (
                <g
                  key={property.id}
                  onClick={() => onSelect(property.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 11 : 7}
                    fill={isSelected ? "#0f766e" : "#1d3557"}
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <text
                    x={pt.x + 13}
                    y={pt.y + 4}
                    fontSize="11"
                    fontWeight={isSelected ? "700" : "600"}
                    fill="#0f172a"
                  >
                    {property.city}, {property.state_code}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Synchronized Active Property Preview */}
        {activeMatch && (
          <div className="flex flex-col justify-between rounded-2xl border border-border bg-surface-soft p-4">
            <div>
              <div className="overflow-hidden rounded-xl bg-white">
                <img
                  src={
                    activeMatch.property.property_images?.[0]?.image_url ||
                    "/demo-properties/single-family.svg"
                  }
                  alt={activeMatch.property.title}
                  className="h-40 w-full object-cover"
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="rounded-full bg-primary px-2.5 py-0.5 font-bold text-primary-foreground">
                  {activeMatch.property.source_label || "DEMO DATA"}
                </span>
                {activeMatch.distanceMiles != null && (
                  <span className="font-semibold text-primary">
                    {activeMatch.distanceMiles} mi away
                  </span>
                )}
              </div>
              <h3 className="font-display mt-2 text-xl font-semibold">
                {activeMatch.property.title}
              </h3>
              <p className="text-xs text-muted-foreground">
                {activeMatch.property.address_line}, {activeMatch.property.city},{" "}
                {activeMatch.property.state_code}
              </p>
              <p className="mt-2 text-sm font-bold text-foreground">
                {activeMatch.property.starting_bid_usd != null
                  ? `Starting Bid: $${activeMatch.property.starting_bid_usd.toLocaleString()}`
                  : "Starting Bid: Not provided"}
              </p>
            </div>
            <Link
              to="/properties/$propertyId"
              params={{ propertyId: activeMatch.property.id }}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
            >
              View Property Details →
            </Link>
          </div>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {matched.map(({ property, distanceMiles }) => {
          const isSelected = activeMatch?.property.id === property.id;
          return (
            <button
              key={property.id}
              type="button"
              onClick={() => onSelect(property.id)}
              className={`flex items-center justify-between rounded-xl border p-3 text-left text-xs transition-colors ${
                isSelected ? "border-primary bg-surface-blue" : "border-border hover:bg-muted"
              }`}
            >
              <div>
                <div className="font-semibold">{property.title}</div>
                <div className="text-muted-foreground">
                  {property.city}, {property.state_code}
                  {distanceMiles != null ? ` · ${distanceMiles} mi` : ""}
                </div>
              </div>
              <span className="font-bold text-primary">
                {property.starting_bid_usd != null
                  ? `$${property.starting_bid_usd.toLocaleString()}`
                  : "N/A"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
