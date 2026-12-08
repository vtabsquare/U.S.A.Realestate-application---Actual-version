import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Info,
  MapPin,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import { normalizeUsStateCode } from "@/lib/auth-form-schemas";
import { useAuth } from "@/lib/auth-context";
import { ensureScheduledRegionalSyncFn } from "@/lib/server-actions";
import { getSupabaseClient } from "@/lib/supabase";
import { US_STATES } from "@/lib/us-states";
import type {
  RegionalAdvertisement,
  RegionalFeaturedProperty,
  RegionalMarketStat,
  RegionalStatCategory,
  UserLocation,
} from "@/types/database";

const CATEGORY_BADGE_LABELS: Record<RegionalStatCategory, string> = {
  estimated_home_value: "Estimated Home Value",
  median_sale_price: "Recorded Median Sale Price",
  residential_land_value: "Residential Land Value",
  agricultural_land_value: "Agricultural Land Value",
  commercial_land_value: "Commercial Land Value",
  price_trend: "Price Trend",
  appreciation: "Market Appreciation",
  fact: "Regional Fact",
};

function formatCurrencyUsd(value: number | null): string {
  if (value == null) return "Price on dossier";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

export function useRegionalAdData() {
  const { user, profile } = useAuth();
  const enrolledStateCode = normalizeUsStateCode(profile?.preferences?.state_code);

  const [savedCity, setSavedCity] = useState<string | null>(null);
  const [savedStateCode, setSavedStateCode] = useState<string | null>(null);
  const [visitorStateCode, setVisitorStateCode] = useState<string>("TX");

  const [ads, setAds] = useState<RegionalAdvertisement[]>([]);
  const [stats, setStats] = useState<RegionalMarketStat[]>([]);
  const [featuredProperties, setFeaturedProperties] = useState<RegionalFeaturedProperty[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !user) {
      setSavedCity(null);
      setSavedStateCode(null);
      return;
    }

    supabase
      .from("user_locations")
      .select("state_code, city")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        const loc = data as Pick<UserLocation, "state_code" | "city"> | null;
        if (loc?.state_code) {
          setSavedStateCode(normalizeUsStateCode(loc.state_code));
          setSavedCity(loc.city || null);
        } else {
          setSavedStateCode(enrolledStateCode);
          setSavedCity(null);
        }
      });
  }, [user, enrolledStateCode]);

  const activeStateCode = useMemo(() => {
    if (user) {
      return savedStateCode || enrolledStateCode || "TX";
    }
    return visitorStateCode;
  }, [user, savedStateCode, enrolledStateCode, visitorStateCode]);

  const activeStateName = useMemo(() => {
    return US_STATES.find((s) => s.code === activeStateCode)?.name ?? activeStateCode;
  }, [activeStateCode]);

  useEffect(() => {
    ensureScheduledRegionalSyncFn().catch(() => {
      // Non-blocking background sync check
    });
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.all([
      supabase
        .from("regional_advertisements")
        .select("*")
        .eq("state_code", activeStateCode)
        .eq("is_active", true)
        .order("priority", { ascending: true }),
      supabase
        .from("regional_market_stats")
        .select("*")
        .eq("state_code", activeStateCode)
        .eq("is_active", true)
        .order("priority", { ascending: true }),
      supabase.rpc("get_regional_featured_properties", {
        p_state_code: activeStateCode,
        p_limit: 3,
      }),
    ]).then(([adsRes, statsRes, propsRes]) => {
      if (cancelled) return;
      setAds((adsRes.data as RegionalAdvertisement[]) ?? []);
      setStats((statsRes.data as RegionalMarketStat[]) ?? []);
      setFeaturedProperties((propsRes.data as RegionalFeaturedProperty[]) ?? []);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeStateCode]);

  const heroAd = useMemo(
    () => ads.find((ad) => ad.ad_type === "hero") ?? ads[0] ?? null,
    [ads],
  );

  const carouselAds = useMemo(() => {
    const items = ads.filter((ad) => ad.ad_type === "carousel");
    return items.length > 0 ? items : ads;
  }, [ads]);

  const marketMetrics = useMemo(
    () => stats.filter((s) => s.stat_category !== "fact"),
    [stats],
  );

  const regionalFacts = useMemo(
    () => stats.filter((s) => s.stat_category === "fact"),
    [stats],
  );

  const locationDisplay = savedCity ? `${savedCity}, ${activeStateName}` : activeStateName;

  return {
    user,
    activeStateCode,
    activeStateName,
    locationDisplay,
    visitorStateCode,
    setVisitorStateCode,
    heroAd,
    carouselAds,
    marketMetrics,
    regionalFacts,
    featuredProperties,
    loading,
  };
}

/**
 * Animated, glassmorphic Regional Market & Stats showcase designed to live
 * directly inside the top hero stage and alternate with the Landing Hero.
 */
export function RegionalHeroStatsView({
  data,
}: {
  data: ReturnType<typeof useRegionalAdData>;
}) {
  const {
    user,
    activeStateCode,
    activeStateName,
    locationDisplay,
    visitorStateCode,
    setVisitorStateCode,
    heroAd,
    carouselAds,
    marketMetrics,
    regionalFacts,
    loading,
  } = data;

  const [highlightIdx, setHighlightIdx] = useState(0);

  useEffect(() => {
    if (carouselAds.length <= 1) return;
    const t = setInterval(() => {
      setHighlightIdx((prev) => (prev + 1) % carouselAds.length);
    }, 3500);
    return () => clearInterval(t);
  }, [carouselAds.length]);

  const activeHighlight = carouselAds[highlightIdx % Math.max(carouselAds.length, 1)] ?? null;

  return (
    <motion.div
      key={`regional-stage-${activeStateCode}`}
      initial={{ opacity: 0, y: 20, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -16, scale: 0.985 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full flex-col justify-between gap-6"
    >
      {/* Top Row: Region Badge + Headline + Visitor Region Picker */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-3">
          <motion.div
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, delay: 0.05 }}
            className="inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/20 px-3.5 py-1.5 text-xs font-semibold text-violet-100 backdrop-blur-md"
          >
            <MapPin className="h-3.5 w-3.5 text-amber-300" />
            <span>
              {user
                ? `Personalized for ${locationDisplay}`
                : `${activeStateName} Regional Market Spotlight`}
            </span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.08 }}
            className="text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl"
          >
            {heroAd?.headline || `${activeStateName} Real Estate & Auction Insights`}
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.14 }}
            className="max-w-xl text-sm leading-relaxed text-slate-200/90"
          >
            {heroAd?.description ||
              `Verified market benchmarks, regional trends, and live auction opportunities tailored to ${activeStateName}.`}
          </motion.p>
        </div>

        {!user && (
          <div className="flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-2 text-xs text-white backdrop-blur-md">
            <Compass className="h-3.5 w-3.5 text-violet-200" />
            <label htmlFor="heroRegionPicker" className="font-medium text-slate-200">
              Region:
            </label>
            <select
              id="heroRegionPicker"
              value={visitorStateCode}
              onChange={(e) => setVisitorStateCode(e.target.value)}
              className="bg-transparent font-bold text-white focus:outline-none [&>option]:text-slate-900"
            >
              {US_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name} ({st.code})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Middle Row: Animated Verified Market Benchmarks + Regional Fact / Highlight */}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl bg-white/10" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3.5 lg:grid-cols-12">
          {/* Verified Market Stats Cards */}
          <div className="grid gap-3 sm:grid-cols-3 lg:col-span-8">
            {marketMetrics.slice(0, 3).map((metric, idx) => (
              <motion.div
                key={metric.id}
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.45, delay: 0.12 + idx * 0.08 }}
                className="flex flex-col justify-between rounded-2xl border border-white/15 bg-white/10 p-4 text-white backdrop-blur-md transition-colors hover:bg-white/15"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md bg-violet-500/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-100">
                      {CATEGORY_BADGE_LABELS[metric.stat_category]}
                    </span>
                    <BarChart3 className="h-3.5 w-3.5 text-amber-300" />
                  </div>
                  <div className="mt-2.5 text-2xl font-bold tracking-tight text-white">
                    {metric.stat_value}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-violet-100">
                    {metric.stat_label}
                  </div>
                </div>
                <div className="mt-3 border-t border-white/10 pt-2 text-[10px] text-slate-300">
                  {metric.source_name} · {metric.observation_date}
                </div>
              </motion.div>
            ))}
          </div>

          {/* Regional Fact + Highlight / Featured Property Card */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.28 }}
            className="flex flex-col justify-between rounded-2xl border border-white/15 bg-slate-950/60 p-4 text-white backdrop-blur-md lg:col-span-4"
          >
            {regionalFacts[0] ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {activeStateCode} Market Fact
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                    {regionalFacts[0].stat_value}
                  </span>
                </div>
                <div className="text-sm font-bold text-white">{regionalFacts[0].stat_label}</div>
                {regionalFacts[0].stat_detail && (
                  <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-300">
                    {regionalFacts[0].stat_detail}
                  </p>
                )}
              </div>
            ) : activeHighlight ? (
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Regional Highlight
                </span>
                <div className="text-sm font-bold text-white">{activeHighlight.headline}</div>
                <p className="line-clamp-2 text-[11px] text-slate-300">
                  {activeHighlight.description}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {activeStateCode} Market Fact
                </span>
                <div className="text-sm font-bold text-white">
                  {activeStateName} Real Estate Market
                </div>
                <p className="text-[11px] leading-relaxed text-slate-300">
                  {activeStateName} benchmarks are updated daily from Zillow Research (ZHVI) and
                  the Federal Housing Finance Agency (FHFA) Purchase-Only House Price Index.
                </p>
              </div>
            )}
          </motion.div>
        </div>
      )}

      {/* Bottom Row: CTAs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to={(heroAd?.cta_url as "/properties" | "/dashboard" | "/register") || "/properties"}
            className="hero-pill-cta"
          >
            <span>{heroAd?.cta_label || `Explore ${activeStateName} Properties`}</span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-primary">
              <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
          {!user && (
            <Link
              to="/register"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur hover:bg-white/20"
            >
              Register in {activeStateCode}
            </Link>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-slate-300/85">
          <Info className="h-3.5 w-3.5 text-violet-300" />
          <span>Synced from U.S. Census Bureau, FHFA, USDA &amp; Zillow Research</span>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * Standalone RegionalAdSection (kept for reuse if needed).
 */
export function RegionalAdSection() {
  const data = useRegionalAdData();
  const [carouselIdx, setCarouselIdx] = useState(0);
  const { carouselAds, activeStateName } = data;

  return (
    <section className="border-b border-border bg-card px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-foreground">{activeStateName} Highlights</h2>
          {carouselAds.length > 1 && (
            <div className="flex gap-1.5">
              <button
                type="button"
                aria-label="Previous"
                onClick={() =>
                  setCarouselIdx((prev) => (prev - 1 + carouselAds.length) % carouselAds.length)
                }
                className="grid h-8 w-8 place-items-center rounded-lg border border-border"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next"
                onClick={() => setCarouselIdx((prev) => (prev + 1) % carouselAds.length)}
                className="grid h-8 w-8 place-items-center rounded-lg border border-border"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        <AnimatePresence mode="wait">
          {carouselAds[carouselIdx % Math.max(carouselAds.length, 1)] && (
            <motion.div
              key={carouselAds[carouselIdx % carouselAds.length]?.id}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              className="rounded-2xl border border-border bg-surface-soft p-5"
            >
              <div className="font-bold">
                {carouselAds[carouselIdx % carouselAds.length]?.headline}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {carouselAds[carouselIdx % carouselAds.length]?.description}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
