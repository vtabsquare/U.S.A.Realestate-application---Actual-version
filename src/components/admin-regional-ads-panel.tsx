import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Calendar,
  CheckCircle2,
  Eye,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";

import { useAuth } from "@/lib/auth-context";
import { adminTriggerRegionalSyncFn } from "@/lib/server-actions";
import { getSupabaseClient } from "@/lib/supabase";
import { US_STATES } from "@/lib/us-states";
import type {
  RegionalAdType,
  RegionalAdvertisement,
  RegionalDataSyncRun,
  RegionalMarketStat,
  RegionalStatCategory,
} from "@/types/database";

const LOCAL_IMAGE_PRESETS = [
  { label: "Modern Residence", url: "/images/hero-residence.jpg" },
  { label: "Coastal Villa", url: "/images/villa-sunset.jpg" },
  { label: "Interior Architecture", url: "/images/interior-values.jpg" },
];

const STAT_CATEGORIES: Array<{ value: RegionalStatCategory; label: string }> = [
  { value: "estimated_home_value", label: "Estimated Home Value" },
  { value: "median_sale_price", label: "Recorded Median Sale Price" },
  { value: "residential_land_value", label: "Residential Land Value" },
  { value: "agricultural_land_value", label: "Agricultural Land Value" },
  { value: "commercial_land_value", label: "Commercial Land Value" },
  { value: "price_trend", label: "Price Trend" },
  { value: "appreciation", label: "Market Appreciation" },
  { value: "fact", label: "Regional Real Estate Fact" },
];

export function AdminRegionalAdsPanel() {
  const { session, user } = useAuth();

  const [ads, setAds] = useState<RegionalAdvertisement[]>([]);
  const [stats, setStats] = useState<RegionalMarketStat[]>([]);
  const [syncRuns, setSyncRuns] = useState<RegionalDataSyncRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Ad Form State
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adStateCode, setAdStateCode] = useState("TX");
  const [adCity, setAdCity] = useState("");
  const [adType, setAdType] = useState<RegionalAdType>("hero");
  const [headline, setHeadline] = useState("");
  const [subheadline, setSubheadline] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("/images/hero-residence.jpg");
  const [ctaLabel, setCtaLabel] = useState("Explore Properties");
  const [ctaUrl, setCtaUrl] = useState("/properties");
  const [adPriority, setAdPriority] = useState("1");
  const [publishedAt, setPublishedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [expiresAt, setExpiresAt] = useState("");
  const [adActive, setAdActive] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [savingAd, setSavingAd] = useState(false);

  // Market Stat Form State
  const [statStateCode, setStatStateCode] = useState("TX");
  const [statCategory, setStatCategory] = useState<RegionalStatCategory>("estimated_home_value");
  const [statLabel, setStatLabel] = useState("");
  const [statValue, setStatValue] = useState("");
  const [statDetail, setStatDetail] = useState("");
  const [sourceName, setSourceName] = useState("Zillow Research (ZHVI)");
  const [observationDate, setObservationDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [statPriority, setStatPriority] = useState("1");
  const [savingStat, setSavingStat] = useState(false);

  const loadAll = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setLoading(true);
    const [adsRes, statsRes, syncRes] = await Promise.all([
      supabase
        .from("regional_advertisements")
        .select("*")
        .order("state_code", { ascending: true })
        .order("priority", { ascending: true }),
      supabase
        .from("regional_market_stats")
        .select("*")
        .order("state_code", { ascending: true })
        .order("priority", { ascending: true }),
      supabase
        .from("regional_data_sync_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(20),
    ]);
    setAds((adsRes.data as RegionalAdvertisement[]) ?? []);
    setStats((statsRes.data as RegionalMarketStat[]) ?? []);
    setSyncRuns((syncRes.data as RegionalDataSyncRun[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function resetAdForm() {
    setEditingAdId(null);
    setAdStateCode("TX");
    setAdCity("");
    setAdType("hero");
    setHeadline("");
    setSubheadline("");
    setDescription("");
    setImageUrl("/images/hero-residence.jpg");
    setCtaLabel("Explore Properties");
    setCtaUrl("/properties");
    setAdPriority("1");
    setPublishedAt(new Date().toISOString().slice(0, 16));
    setExpiresAt("");
    setAdActive(true);
  }

  function startEditAd(ad: RegionalAdvertisement) {
    setEditingAdId(ad.id);
    setAdStateCode(ad.state_code);
    setAdCity(ad.city ?? "");
    setAdType(ad.ad_type);
    setHeadline(ad.headline);
    setSubheadline(ad.subheadline ?? "");
    setDescription(ad.description);
    setImageUrl(ad.image_url);
    setCtaLabel(ad.cta_label);
    setCtaUrl(ad.cta_url);
    setAdPriority(String(ad.priority));
    setPublishedAt(ad.published_at ? ad.published_at.slice(0, 16) : "");
    setExpiresAt(ad.expires_at ? ad.expires_at.slice(0, 16) : "");
    setAdActive(ad.is_active);
    setShowPreview(true);
  }

  async function handleSaveAd(e: FormEvent) {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setErrorMsg("");
    setFeedback("");

    if (!headline.trim() || !description.trim() || !imageUrl.trim()) {
      setErrorMsg("Headline, description, and image URL are required.");
      return;
    }

    setSavingAd(true);
    try {
      const payload = {
        state_code: adStateCode,
        city: adCity.trim() || null,
        ad_type: adType,
        headline: headline.trim(),
        subheadline: subheadline.trim() || null,
        description: description.trim(),
        image_url: imageUrl.trim(),
        cta_label: ctaLabel.trim() || "Explore Properties",
        cta_url: ctaUrl.trim() || "/properties",
        priority: Number(adPriority) || 10,
        is_active: adActive,
        published_at: publishedAt ? new Date(publishedAt).toISOString() : new Date().toISOString(),
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
        created_by: user?.id ?? null,
      };

      const { error } = editingAdId
        ? await supabase.from("regional_advertisements").update(payload).eq("id", editingAdId)
        : await supabase.from("regional_advertisements").insert(payload);

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setFeedback(editingAdId ? "Regional advertisement updated." : "Regional advertisement created.");
      resetAdForm();
      await loadAll();
    } finally {
      setSavingAd(false);
    }
  }

  async function toggleAdActive(ad: RegionalAdvertisement) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase
      .from("regional_advertisements")
      .update({ is_active: !ad.is_active })
      .eq("id", ad.id);
    await loadAll();
  }

  async function deleteAd(id: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.from("regional_advertisements").delete().eq("id", id);
    await loadAll();
  }

  async function handleSaveStat(e: FormEvent) {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setErrorMsg("");
    setFeedback("");

    if (!statLabel.trim() || !statValue.trim() || !sourceName.trim() || !observationDate) {
      setErrorMsg("Label, value, verified source name, and observation date are required.");
      return;
    }

    setSavingStat(true);
    try {
      const { error } = await supabase.from("regional_market_stats").insert({
        state_code: statStateCode,
        stat_category: statCategory,
        stat_label: statLabel.trim(),
        stat_value: statValue.trim(),
        stat_detail: statDetail.trim() || null,
        source_name: sourceName.trim(),
        observation_date: observationDate,
        priority: Number(statPriority) || 10,
        is_active: true,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      setFeedback("Verified regional market statistic added.");
      setStatLabel("");
      setStatValue("");
      setStatDetail("");
      await loadAll();
    } finally {
      setSavingStat(false);
    }
  }

  async function toggleStatActive(stat: RegionalMarketStat) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase
      .from("regional_market_stats")
      .update({ is_active: !stat.is_active })
      .eq("id", stat.id);
    await loadAll();
  }

  async function deleteStat(id: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.from("regional_market_stats").delete().eq("id", id);
    await loadAll();
  }

  async function handleTriggerSync() {
    if (!session?.access_token) return;
    setSyncing(true);
    setErrorMsg("");
    setFeedback("");
    try {
      const res = await adminTriggerRegionalSyncFn({
        data: { accessToken: session.access_token },
      });
      if (!res.ok) {
        setErrorMsg("error" in res ? String(res.error) : "details" in res ? res.details : "Sync failed.");
      } else {
        setFeedback("details" in res ? res.details : "Market data synced.");
      }
      await loadAll();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="form-message form-message-error" role="alert">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="form-message form-message-info" role="status">
          {feedback}
        </div>
      )}

      {/* 1. Scheduled Market Data Sync Panel (Daily 9:00 AM) */}
      <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-foreground">
                Daily 9:00 AM Market Data Scheduler
              </h3>
              <span className="rounded-full bg-surface-blue px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                Runs daily at 09:00 AM
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Automatically fetches verified Zillow ZHVI, FHFA HPI, U.S. Census ACS, and USDA NASS
              data every day at 9:00 AM. Next scheduled run:{" "}
              <strong className="text-foreground">
                {(() => {
                  const now = new Date();
                  const next = new Date(now);
                  next.setHours(9, 0, 0, 0);
                  if (next <= now) next.setDate(next.getDate() + 1);
                  return next.toLocaleString();
                })()}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold hover:bg-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Logs
            </button>
            <button
              type="button"
              onClick={handleTriggerSync}
              disabled={syncing}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-brand-deep disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing Market Data..." : "Sync Latest Market Data Now"}
            </button>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Scheduler Execution Logs ({syncRuns.length})
          </div>
          {syncRuns.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface-soft p-4 text-xs text-muted-foreground">
              No scheduler runs recorded yet. Click &ldquo;Sync Latest Market Data Now&rdquo; or
              wait for the 9:00 AM daily run.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-soft text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Trigger</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Records</th>
                    <th className="px-3 py-2 font-semibold">Details</th>
                    <th className="px-3 py-2 font-semibold">Completed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {syncRuns.map((run) => (
                    <tr key={run.id}>
                      <td className="px-3 py-2 font-medium capitalize">{run.trigger_type}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            run.status === "success"
                              ? "bg-emerald-50 text-emerald-700"
                              : run.status === "partial"
                                ? "bg-amber-50 text-amber-800"
                                : "bg-red-50 text-red-700"
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold">{run.records_updated}</td>
                      <td className="max-w-md px-3 py-2 text-[11px] text-muted-foreground">
                        {run.details || run.source_name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {run.completed_at ? new Date(run.completed_at).toLocaleString() : "Running"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 2. Regional Advertisements CRUD + Live Preview */}
      <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">
              {editingAdId ? "Edit Regional Advertisement" : "Create Regional Advertisement"}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted"
          >
            <Eye className="h-3.5 w-3.5" />
            {showPreview ? "Hide Preview" : "Preview Ad"}
          </button>
        </div>

        {showPreview && (
          <div className="relative overflow-hidden rounded-2xl border border-border bg-slate-950 p-6 text-white">
            <img
              src={imageUrl || "/images/hero-residence.jpg"}
              alt="Ad preview"
              className="absolute inset-0 h-full w-full object-cover opacity-45"
            />
            <div className="relative space-y-2">
              <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
                Preview · {adCity ? `${adCity}, ` : ""}
                {adStateCode} · {adType.toUpperCase()}
              </span>
              {subheadline && (
                <div className="text-xs font-bold uppercase tracking-wider text-amber-200">
                  {subheadline}
                </div>
              )}
              <h4 className="text-xl font-bold">{headline || "Headline Preview"}</h4>
              <p className="max-w-xl text-xs text-slate-200">
                {description || "Advertisement description preview will appear here."}
              </p>
              <span className="inline-flex rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold">
                {ctaLabel || "Explore Properties"}
              </span>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveAd} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">Target State</label>
            <select
              value={adStateCode}
              onChange={(e) => setAdStateCode(e.target.value)}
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
            <label className="mb-1 block text-xs font-semibold">City / Locality (optional)</label>
            <input
              type="text"
              value={adCity}
              onChange={(e) => setAdCity(e.target.value)}
              placeholder="e.g. Austin"
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Placement Type</label>
            <select
              value={adType}
              onChange={(e) => setAdType(e.target.value as RegionalAdType)}
              className="form-input"
            >
              <option value="hero">Regional Hero Ad</option>
              <option value="carousel">Carousel Highlight Card</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Headline</label>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="e.g. Texas Auction & Land Opportunities"
              className="form-input"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Subheadline (optional)</label>
            <input
              type="text"
              value={subheadline}
              onChange={(e) => setSubheadline(e.target.value)}
              placeholder="e.g. Lone Star Market Insights"
              className="form-input"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-xs font-semibold">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the regional real estate opportunity..."
              className="form-input"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Image URL</label>
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              className="form-input"
              required
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {LOCAL_IMAGE_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => setImageUrl(preset.url)}
                  className="rounded-md border border-border bg-surface-soft px-2 py-0.5 text-[11px] font-medium hover:bg-muted"
                >
                  Use {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Display Priority</label>
            <input
              type="number"
              min={1}
              value={adPriority}
              onChange={(e) => setAdPriority(e.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">CTA Label</label>
            <input
              type="text"
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">CTA Route</label>
            <input
              type="text"
              value={ctaUrl}
              onChange={(e) => setCtaUrl(e.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Publish Date</label>
            <input
              type="datetime-local"
              value={publishedAt}
              onChange={(e) => setPublishedAt(e.target.value)}
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Expiry Date (optional)</label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="form-input"
            />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={adActive}
              onChange={(e) => setAdActive(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Active immediately
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={savingAd}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-brand-deep"
            >
              <Plus className="h-3.5 w-3.5" />
              {savingAd ? "Saving..." : editingAdId ? "Update Advertisement" : "Publish Advertisement"}
            </button>
            {editingAdId && (
              <button
                type="button"
                onClick={resetAdForm}
                className="min-h-[40px] rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted"
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>

        {/* Existing Ads List */}
        <div className="space-y-2 pt-2">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Configured Regional Advertisements ({ads.length})
          </div>
          {loading ? (
            <div className="h-20 animate-pulse rounded-xl bg-muted" />
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border">
              {ads.map((ad) => (
                <div
                  key={ad.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                      <span className="rounded bg-surface-blue px-1.5 py-0.5 text-[10px] font-bold text-primary">
                        {ad.state_code}
                      </span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase">
                        {ad.ad_type}
                      </span>
                      <span className="truncate">{ad.headline}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      Priority {ad.priority} · {ad.is_active ? "Active" : "Inactive"}
                      {ad.expires_at ? ` · Expires ${new Date(ad.expires_at).toLocaleDateString()}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleAdActive(ad)}
                      className="rounded-lg border border-border px-2.5 py-1 font-semibold hover:bg-muted"
                    >
                      {ad.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditAd(ad)}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-border hover:bg-muted"
                      aria-label="Edit advertisement"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteAd(ad.id)}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-border text-destructive hover:bg-destructive/10"
                      aria-label="Delete advertisement"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Verified Market Statistics & Facts */}
      <section className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-5">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-primary" />
          <h3 className="text-base font-bold text-foreground">
            Add Verified Regional Market Statistic or Fact
          </h3>
        </div>

        <form onSubmit={handleSaveStat} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold">State</label>
            <select
              value={statStateCode}
              onChange={(e) => setStatStateCode(e.target.value)}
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
            <label className="mb-1 block text-xs font-semibold">Category</label>
            <select
              value={statCategory}
              onChange={(e) => setStatCategory(e.target.value as RegionalStatCategory)}
              className="form-input"
            >
              {STAT_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Metric Label</label>
            <input
              type="text"
              value={statLabel}
              onChange={(e) => setStatLabel(e.target.value)}
              placeholder="e.g. Typical Home Value (ZHVI)"
              className="form-input"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Value</label>
            <input
              type="text"
              value={statValue}
              onChange={(e) => setStatValue(e.target.value)}
              placeholder="e.g. $302,450"
              className="form-input"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Verified Source Name</label>
            <input
              type="text"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="e.g. FHFA House Price Index"
              className="form-input"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Observation Date</label>
            <input
              type="date"
              value={observationDate}
              onChange={(e) => setObservationDate(e.target.value)}
              className="form-input"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Context Detail (optional)</label>
            <input
              type="text"
              value={statDetail}
              onChange={(e) => setStatDetail(e.target.value)}
              placeholder="Brief explanation of the metric or regional fact..."
              className="form-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Priority</label>
            <input
              type="number"
              min={1}
              value={statPriority}
              onChange={(e) => setStatPriority(e.target.value)}
              className="form-input"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={savingStat}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-brand-deep"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savingStat ? "Saving..." : "Add Verified Market Stat"}
            </button>
          </div>
        </form>

        <div className="divide-y divide-border rounded-xl border border-border">
          {stats.map((st) => (
            <div key={st.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                  <span className="rounded bg-surface-blue px-1.5 py-0.5 text-[10px] font-bold text-primary">
                    {st.state_code}
                  </span>
                  <span>{st.stat_label}:</span>
                  <span className="text-primary">{st.stat_value}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  {st.source_name} · Observed {st.observation_date} ·{" "}
                  {st.is_active ? "Active" : "Hidden"}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleStatActive(st)}
                  className="rounded-lg border border-border px-2.5 py-1 font-semibold hover:bg-muted"
                >
                  {st.is_active ? "Hide" : "Show"}
                </button>
                <button
                  type="button"
                  onClick={() => deleteStat(st.id)}
                  className="grid h-7 w-7 place-items-center rounded-lg border border-border text-destructive hover:bg-destructive/10"
                  aria-label="Delete market statistic"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
