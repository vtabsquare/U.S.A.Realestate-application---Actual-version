import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Compass, MapPin, Pencil } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/lib/auth-context";
import {
  MAX_SEARCH_RADIUS_MILES,
  MIN_SEARCH_RADIUS_MILES,
  PRESET_RADII_MILES,
  locationQuestionnaireSchema,
} from "@/lib/marketplace-schemas";
import { normalizeUsStateCode } from "@/lib/auth-form-schemas";
import { getSupabaseClient } from "@/lib/supabase";
import { US_STATES, resolveApproximateUsLocation } from "@/lib/us-states";
import type { UserLocation } from "@/types/database";

export const Route = createFileRoute("/onboarding/location")({
  head: () => ({
    meta: [{ title: "Preferred US Location | OpenBid" }],
  }),
  component: PreferredLocationPage,
});

function PreferredLocationPage() {
  return (
    <AuthGuard
      title="Preferred US Location"
      subtitle="Choose where you want to search for auction properties. Coordinates and radius are stored privately."
      requiredStage="location"
    >
      <PreferredLocationContent />
    </AuthGuard>
  );
}

function PreferredLocationContent() {
  const { user, profile, isBuyerCapable, isSellerCapable, refreshUserData } = useAuth();
  const enrolledStateCode = normalizeUsStateCode(profile?.preferences?.state_code);
  const navigate = useNavigate();

  const [entryMode, setEntryMode] = useState<"gps" | "manual">("manual");
  const [stateCode, setStateCode] = useState("TX");
  const [city, setCity] = useState("Austin");
  const [zipCode, setZipCode] = useState("78704");
  const [radiusPreset, setRadiusPreset] = useState<number | "custom">(25);
  const [customRadius, setCustomRadius] = useState("35");
  const [latitude, setLatitude] = useState<number | null>(30.2672);
  const [longitude, setLongitude] = useState<number | null>(-97.7431);
  const [locationLabel, setLocationLabel] = useState("Austin, TX 78704");
  const [resolutionNote, setResolutionNote] = useState(
    "Using approximate US city/state centroid unless a geocoding API key is configured.",
  );
  const [locationConfirmed, setLocationConfirmed] = useState(true);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [hasSavedLocation, setHasSavedLocation] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !user) {
      setLoadingInitial(false);
      return;
    }

    supabase
      .from("user_locations")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        const loc = data as UserLocation | null;
        if (!loc) {
          setHasSavedLocation(false);
          setIsEditing(true);
          // No saved location yet: default the search area to the state enrolled at registration.
          if (enrolledStateCode && enrolledStateCode !== "TX") {
            const enrolledState = US_STATES.find((st) => st.code === enrolledStateCode);
            setStateCode(enrolledStateCode);
            setCity("");
            setZipCode("");
            setLatitude(enrolledState?.lat ?? null);
            setLongitude(enrolledState?.lng ?? null);
            setLocationLabel(enrolledState ? `${enrolledState.name}, ${enrolledStateCode}` : enrolledStateCode);
            setResolutionNote(
              "Defaulted to your enrolled state. Enter your city or ZIP and resolve it for a more precise search radius.",
            );
          }
          setLoadingInitial(false);
          return;
        }
        setEntryMode(loc.entry_mode);
        setStateCode(loc.state_code);
        setCity(loc.city);
        setZipCode(loc.zip_code ?? "");
        setLatitude(loc.latitude);
        setLongitude(loc.longitude);
        setLocationLabel(loc.location_label);
        setLocationConfirmed(loc.location_confirmed);
        if (PRESET_RADII_MILES.includes(loc.radius_miles as (typeof PRESET_RADII_MILES)[number])) {
          setRadiusPreset(loc.radius_miles);
        } else {
          setRadiusPreset("custom");
          setCustomRadius(String(loc.radius_miles));
        }
        setHasSavedLocation(true);
        setIsEditing(false);
        setLoadingInitial(false);
      });
  }, [user, enrolledStateCode]);

  if (!isBuyerCapable && isSellerCapable) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Seller-only accounts specify operating states inside the Seller questionnaire and do not
        require a buyer search radius.
      </div>
    );
  }

  function handleResolveManual() {
    const resolved = resolveApproximateUsLocation(stateCode, city || stateCode, zipCode);
    setEntryMode("manual");
    setLatitude(resolved.latitude);
    setLongitude(resolved.longitude);
    setLocationLabel(resolved.label);
    setLocationConfirmed(true);
    setResolutionNote(
      resolved.precision === "city_centroid"
        ? "Resolved to approximate US city centroid. Configure a geocoding provider key for street/ZIP-level precision."
        : "Resolved to approximate US state center. Configure a geocoding provider key for exact city/ZIP radius matching.",
    );
  }

  function handleRequestGps() {
    setIssues([]);
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setEntryMode("manual");
      setIssues(["Location services are not available in this browser. Please enter your location manually."]);
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(5));
        const lng = Number(position.coords.longitude.toFixed(5));
        setEntryMode("gps");
        setLatitude(lat);
        setLongitude(lng);
        setLocationConfirmed(true);

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1`,
          );
          if (res.ok) {
            const geo = (await res.json()) as {
              address?: {
                city?: string;
                town?: string;
                village?: string;
                county?: string;
                state?: string;
                postcode?: string;
                country_code?: string;
                "ISO3166-2-lvl4"?: string;
              };
            };
            const addr = geo.address;
            if (addr) {
              const detectedCity =
                addr.city || addr.town || addr.village || addr.county || "";
              const detectedZip = addr.postcode?.match(/\d{5}/)?.[0] ?? "";
              const isoState = addr["ISO3166-2-lvl4"]?.startsWith("US-")
                ? addr["ISO3166-2-lvl4"].slice(3)
                : undefined;
              const matchedUsState = US_STATES.find(
                (s) =>
                  s.code === isoState ||
                  s.name.toLowerCase() === (addr.state ?? "").toLowerCase(),
              );

              if (detectedCity) setCity(detectedCity);
              if (detectedZip) setZipCode(detectedZip);
              if (matchedUsState) setStateCode(matchedUsState.code);

              const activeState = matchedUsState?.code ?? stateCode;
              const labelParts = [detectedCity || city, activeState, detectedZip]
                .filter(Boolean)
                .join(", ");
              setLocationLabel(labelParts || `Current GPS Location (${activeState})`);
              setResolutionNote(
                addr.country_code && addr.country_code !== "us"
                  ? `Detected GPS location (${detectedCity || "outside US"}). US State remains ${activeState} for US property matching.`
                  : "Resolved from your device GPS coordinates (kept private and never displayed publicly).",
              );
              setGpsLoading(false);
              return;
            }
          }
        } catch {
          // Fall back silently to raw GPS coordinates if reverse geocoding is unavailable
        }

        setLocationLabel(`Current GPS Location (${stateCode || "US"})`);
        setResolutionNote("Using device GPS coordinates (kept private and never displayed publicly).");
        setGpsLoading(false);
      },
      () => {
        setGpsLoading(false);
        setEntryMode("manual");
        setIssues([
          "Location permission was denied or unavailable. You can continue with manual US state, city, and ZIP entry below.",
        ]);
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    let latToSave = latitude;
    let lngToSave = longitude;
    let labelToSave = locationLabel;

    if (entryMode === "manual") {
      const resolved = resolveApproximateUsLocation(stateCode, city, zipCode);
      latToSave = resolved.latitude;
      lngToSave = resolved.longitude;
      labelToSave = resolved.label;
    }

    const radiusMiles = radiusPreset === "custom" ? Number(customRadius) : radiusPreset;

    const parsed = locationQuestionnaireSchema.safeParse({
      entryMode,
      stateCode,
      city: city || stateCode,
      zipCode: zipCode || undefined,
      radiusMiles: Number.isFinite(radiusMiles) ? radiusMiles : 0,
      latitude: latToSave,
      longitude: lngToSave,
      locationConfirmed,
    });

    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => i.message));
      setNotice("");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !user) return;

    setIssues([]);
    setSaving(true);
    setNotice("");

    try {
      const { error } = await supabase.from("user_locations").upsert({
        user_id: user.id,
        entry_mode: parsed.data.entryMode,
        location_label: labelToSave,
        state_code: parsed.data.stateCode,
        city: parsed.data.city,
        zip_code: parsed.data.zipCode || null,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        radius_miles: parsed.data.radiusMiles,
        location_confirmed: true,
      });

      if (error) {
        setIssues([error.message]);
        return;
      }

      await refreshUserData();
      setHasSavedLocation(true);
      setIsEditing(false);
      setNotice(`Saved search area: ${labelToSave} within ${parsed.data.radiusMiles} miles. Property discovery is now unlocked.`);
    } finally {
      setSaving(false);
    }
  }

  if (loadingInitial) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  const activeRadiusMiles = radiusPreset === "custom" ? customRadius : radiusPreset;
  const activeStateName = US_STATES.find((st) => st.code === stateCode)?.name ?? stateCode;

  if (hasSavedLocation && !isEditing) {
    return (
      <div className="space-y-6 rounded-2xl border border-border bg-card p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full bg-surface-blue px-3 py-1 text-xs font-semibold text-primary">
              Saved Location Preference
            </span>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-foreground">
              {locationLabel}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Your preferred US location and mile radius are saved privately to rank nearby auction
              properties.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsEditing(true);
              setIssues([]);
              setNotice("");
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted"
          >
            <Pencil className="h-4 w-4" />
            Edit Preferences
          </button>
        </div>

        <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">US State</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">
              {activeStateName} ({stateCode})
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">City</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">
              {city || "Not specified"}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">ZIP Code</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">
              {zipCode || "Not specified"}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">Search Radius</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">
              {activeRadiusMiles} miles
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-muted-foreground">Entry Method</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">
              {entryMode === "gps" ? "Current GPS Location" : "Manual US Entry"}
            </div>
          </div>
        </div>

        {notice && (
          <p className="form-message form-message-info" role="status">
            {notice}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => navigate({ to: "/properties" })}
            className="primary-action sm:w-auto sm:px-6"
          >
            Browse Properties →
          </button>
          <button
            type="button"
            onClick={() => {
              setIsEditing(true);
              setIssues([]);
              setNotice("");
            }}
            className="min-h-[48px] rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
          >
            Edit Location
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 md:p-6"
    >
      <div className="rounded-xl border border-border bg-surface-soft p-4 text-xs text-muted-foreground">
        <strong className="text-foreground">Why we ask for location:</strong> Your preferred US
        location and mile radius rank nearby auction properties. Exact GPS coordinates are stored
        privately and never shared publicly.
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={handleRequestGps}
          disabled={gpsLoading}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold ${
            entryMode === "gps"
              ? "border-primary bg-surface-blue text-primary"
              : "border-border bg-background hover:bg-muted"
          }`}
        >
          <Compass className="h-4 w-4" />
          {gpsLoading ? "Requesting location..." : "1. Use my current location"}
        </button>

        <button
          type="button"
          onClick={() => setEntryMode("manual")}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold ${
            entryMode === "manual"
              ? "border-primary bg-surface-blue text-primary"
              : "border-border bg-background hover:bg-muted"
          }`}
        >
          <MapPin className="h-4 w-4" />
          1. Enter US location manually
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label htmlFor="locState" className="mb-2 block text-sm font-semibold">
            2. US State
          </label>
          <select
            id="locState"
            value={stateCode}
            onChange={(e) => {
              setStateCode(e.target.value);
              setEntryMode("manual");
            }}
            className="form-input"
          >
            {US_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.name} ({st.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="locCity" className="mb-2 block text-sm font-semibold">
            3. City
          </label>
          <input
            id="locCity"
            type="text"
            className="form-input"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setEntryMode("manual");
            }}
            placeholder="e.g. Austin"
            required
          />
        </div>

        <div>
          <label htmlFor="locZip" className="mb-2 block text-sm font-semibold">
            ZIP code (optional)
          </label>
          <input
            id="locZip"
            type="text"
            inputMode="numeric"
            maxLength={5}
            className="form-input"
            value={zipCode}
            onChange={(e) => {
              setZipCode(e.target.value);
              setEntryMode("manual");
            }}
            placeholder="e.g. 78704"
          />
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={handleResolveManual}
          className="min-h-[40px] rounded-lg border border-border bg-surface-soft px-3.5 text-xs font-semibold hover:bg-muted"
        >
          Preview &amp; Resolve Location
        </button>
        <p className="mt-2 text-xs text-muted-foreground">
          <strong>Resolved area:</strong> {locationLabel} · {resolutionNote}
        </p>
      </div>

      <div>
        <label className="mb-2 block text-sm font-semibold">
          4. How far from this location should we search?
        </label>
        <div className="flex flex-wrap gap-2">
          {PRESET_RADII_MILES.map((miles) => (
            <button
              key={miles}
              type="button"
              onClick={() => setRadiusPreset(miles)}
              className={`min-h-[44px] rounded-xl border px-4 text-sm font-semibold ${
                radiusPreset === miles
                  ? "border-primary bg-surface-blue text-primary"
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              {miles} miles
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRadiusPreset("custom")}
            className={`min-h-[44px] rounded-xl border px-4 text-sm font-semibold ${
              radiusPreset === "custom"
                ? "border-primary bg-surface-blue text-primary"
                : "border-border bg-background text-muted-foreground"
            }`}
          >
            Custom
          </button>
        </div>

        {radiusPreset === "custom" && (
          <div className="mt-3 max-w-xs">
            <label htmlFor="customRadius" className="mb-1 block text-xs font-semibold">
              Custom radius ({MIN_SEARCH_RADIUS_MILES}–{MAX_SEARCH_RADIUS_MILES} miles)
            </label>
            <input
              id="customRadius"
              type="number"
              min={MIN_SEARCH_RADIUS_MILES}
              max={MAX_SEARCH_RADIUS_MILES}
              value={customRadius}
              onChange={(e) => setCustomRadius(e.target.value)}
              className="form-input"
            />
          </div>
        )}
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-soft p-4 text-sm">
        <input
          type="checkbox"
          checked={locationConfirmed}
          onChange={(e) => setLocationConfirmed(e.target.checked)}
          className="mt-1 h-4 w-4 accent-primary"
        />
        <span>I confirm this preferred US search location and radius.</span>
      </label>

      {issues.length > 0 && (
        <div className="form-message form-message-error" role="alert">
          <ul>
            {issues.map((issue, idx) => (
              <li key={idx}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && (
        <p className="form-message form-message-info" role="status">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={saving} className="primary-action sm:w-auto sm:px-6">
          {saving ? "Saving location..." : "Save Preferred Location"}
        </button>
        {hasSavedLocation && (
          <button
            type="button"
            onClick={() => {
              setIsEditing(false);
              setIssues([]);
            }}
            className="min-h-[48px] rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate({ to: "/properties" })}
          className="min-h-[48px] rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
        >
          Browse Properties →
        </button>
      </div>
    </form>
  );
}
