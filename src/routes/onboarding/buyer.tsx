import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Pencil } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/lib/auth-context";
import {
  BUYER_BATHROOM_OPTIONS,
  BUYER_BEDROOM_OPTIONS,
  BUYER_CONDITIONS,
  BUYER_PROPERTY_TYPES,
  BUYER_SIZE_OPTIONS,
  buyerQuestionnaireSchema,
} from "@/lib/marketplace-schemas";
import { getSupabaseClient } from "@/lib/supabase";
import type { BuyerProfile, BuyerPropertyPreferences } from "@/types/database";

export const Route = createFileRoute("/onboarding/buyer")({
  head: () => ({
    meta: [{ title: "Buyer Questionnaire | OpenBid" }],
  }),
  component: BuyerQuestionnairePage,
});

function BuyerQuestionnairePage() {
  return (
    <AuthGuard
      title="Buyer Questionnaire"
      subtitle="Tell us your property preferences in USD. These responses guide property matching and are not a financial qualification."
      requiredStage="questionnaire"
    >
      <BuyerQuestionnaireContent />
    </AuthGuard>
  );
}

function BuyerQuestionnaireContent() {
  const { user, isBuyerCapable, isSellerCapable, refreshUserData } = useAuth();
  const navigate = useNavigate();

  const [buyingAs, setBuyingAs] = useState<"individual" | "company">("individual");
  const [firstTimeBuyer, setFirstTimeBuyer] = useState<"yes" | "no">("no");
  const [propertyTypes, setPropertyTypes] = useState<string[]>(["Single-family home"]);
  const [minBudgetUsd, setMinBudgetUsd] = useState("100000");
  const [maxBudgetUsd, setMaxBudgetUsd] = useState("500000");
  const [acceptableConditions, setAcceptableConditions] = useState<string[]>(["No preference"]);
  const [bedroomsPreference, setBedroomsPreference] = useState("No preference");
  const [bathroomsPreference, setBathroomsPreference] = useState("No preference");
  const [sizePreference, setSizePreference] = useState("No preference");
  const [purchaseMethod, setPurchaseMethod] = useState<"cash" | "financing" | "both" | "not_sure">(
    "both",
  );
  const [fundsAvailable, setFundsAvailable] = useState<"yes" | "no" | "prefer_not_to_say">(
    "prefer_not_to_say",
  );
  const [mortgagePreapproval, setMortgagePreapproval] = useState<
    "yes" | "no" | "not_applicable" | "in_progress"
  >("not_applicable");

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [hasSavedPreferences, setHasSavedPreferences] = useState(false);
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

    Promise.all([
      supabase.from("buyer_profiles").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("buyer_property_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    ]).then(([bpRes, prefRes]) => {
      const bp = bpRes.data as BuyerProfile | null;
      const pref = prefRes.data as BuyerPropertyPreferences | null;

      if (bp) {
        setBuyingAs(bp.buying_as);
        setFirstTimeBuyer(bp.first_time_buyer);
        setPurchaseMethod(bp.purchase_method);
        setFundsAvailable(bp.funds_available);
        setMortgagePreapproval(bp.mortgage_preapproval);
      }
      if (pref) {
        if (pref.property_types.length > 0) setPropertyTypes(pref.property_types);
        if (pref.min_budget_usd != null) setMinBudgetUsd(String(pref.min_budget_usd));
        if (pref.max_budget_usd != null) setMaxBudgetUsd(String(pref.max_budget_usd));
        if (pref.acceptable_conditions.length > 0) {
          setAcceptableConditions(pref.acceptable_conditions);
        }
        setBedroomsPreference(pref.bedrooms_preference);
        setBathroomsPreference(pref.bathrooms_preference);
        setSizePreference(pref.size_preference);
      }
      const saved = Boolean(bp || pref);
      setHasSavedPreferences(saved);
      setIsEditing(!saved);
      setLoadingInitial(false);
    });
  }, [user]);

  if (!isBuyerCapable) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">
          Your account is set to Seller only. Update your profile or use the Seller questionnaire.
        </p>
        <Link
          to="/onboarding/seller"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          Go to Seller Questionnaire
        </Link>
      </div>
    );
  }

  function toggleArrayValue(list: string[], value: string, setter: (next: string[]) => void) {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const minNum = Number(minBudgetUsd);
    const maxNum = Number(maxBudgetUsd);

    const parsed = buyerQuestionnaireSchema.safeParse({
      buyingAs,
      firstTimeBuyer,
      propertyTypes,
      minBudgetUsd: Number.isFinite(minNum) ? minNum : -1,
      maxBudgetUsd: Number.isFinite(maxNum) ? maxNum : -1,
      acceptableConditions,
      bedroomsPreference,
      bathroomsPreference,
      sizePreference,
      purchaseMethod,
      fundsAvailable,
      mortgagePreapproval,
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
      const [bpErr, prefErr] = await Promise.all([
        supabase.from("buyer_profiles").upsert({
          user_id: user.id,
          buying_as: parsed.data.buyingAs,
          first_time_buyer: parsed.data.firstTimeBuyer,
          purchase_method: parsed.data.purchaseMethod,
          funds_available: parsed.data.fundsAvailable,
          mortgage_preapproval: parsed.data.mortgagePreapproval,
        }),
        supabase.from("buyer_property_preferences").upsert({
          user_id: user.id,
          property_types: parsed.data.propertyTypes,
          min_budget_usd: parsed.data.minBudgetUsd,
          max_budget_usd: parsed.data.maxBudgetUsd,
          acceptable_conditions: parsed.data.acceptableConditions,
          bedrooms_preference: parsed.data.bedroomsPreference,
          bathrooms_preference: parsed.data.bathroomsPreference,
          size_preference: parsed.data.sizePreference,
        }),
      ]);

      if (bpErr.error || prefErr.error) {
        setIssues([bpErr.error?.message || prefErr.error?.message || "Failed to save answers."]);
        return;
      }

      await refreshUserData();
      setHasSavedPreferences(true);
      setIsEditing(false);
      setNotice("Buyer preferences saved. Next stage is now unlocked.");
    } finally {
      setSaving(false);
    }
  }

  if (loadingInitial) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  return (
    <div className="space-y-6">
      {/* Institutional Stage 2 Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-[#1a0b3b] via-[#24104f] to-[#0b1324] p-6 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-3 py-0.5 text-[11px] font-bold uppercase tracking-widest text-violet-200">
              Stage 2 of 4 · Buyer Criteria
            </span>
            <h2 className="mt-2 text-xl font-bold tracking-tight">
              Tailor Your U.S. Auction Search
            </h2>
            <p className="mt-1 text-xs text-violet-200/85">
              All 12 preferences guide property matching in USD and are not a financial
              qualification.
            </p>
          </div>
        </div>
      </section>

      {isSellerCapable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-blue px-4 py-3 text-xs">
          <span className="font-semibold text-primary">
            Your account is Both (Buyer & Seller). Complete both sections.
          </span>
          <Link to="/onboarding/seller" className="font-bold text-primary underline">
            Switch to Seller Questionnaire →
          </Link>
        </div>
      )}

      {hasSavedPreferences && !isEditing ? (
        <div className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-xs md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex rounded-full bg-surface-blue px-3 py-1 text-xs font-semibold text-primary">
                Saved Buyer Preferences
              </span>
              <h2 className="mt-2 text-lg font-bold text-foreground">
                Your Auction Search Criteria
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Review your saved preferences below or click Edit Preferences to update them.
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

          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-widest text-primary">
                01 · Buyer Profile
              </div>
              <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Buying As</div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                    {buyingAs}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">First-Time Buyer</div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                    {firstTimeBuyer}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-widest text-primary">
                02 · Property &amp; Budget Criteria (USD)
              </div>
              <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="sm:col-span-2 lg:col-span-3">
                  <div className="text-xs font-medium text-muted-foreground">Property Types</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {propertyTypes.map((type) => (
                      <span
                        key={type}
                        className="rounded-lg border border-primary/20 bg-surface-blue px-2.5 py-1 text-xs font-semibold text-primary"
                      >
                        {type}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Budget Range (USD)</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    ${Number(minBudgetUsd || 0).toLocaleString()} – $
                    {Number(maxBudgetUsd || 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Acceptable Condition
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {acceptableConditions.join(", ")}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Bedrooms</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {bedroomsPreference}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Bathrooms</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {bathroomsPreference}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Property Size</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {sizePreference}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-widest text-primary">
                03 · Purchase &amp; Financing Preferences
              </div>
              <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Purchase Method</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {purchaseMethod === "cash"
                      ? "Cash"
                      : purchaseMethod === "financing"
                        ? "Financing"
                        : purchaseMethod === "both"
                          ? "Both"
                          : "Not sure yet"}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Funds Available</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {fundsAvailable === "prefer_not_to_say"
                      ? "Prefer not to say"
                      : fundsAvailable === "yes"
                        ? "Yes"
                        : "No"}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Mortgage Pre-Approval
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {mortgagePreapproval === "not_applicable"
                      ? "Not applicable"
                      : mortgagePreapproval === "in_progress"
                        ? "In progress"
                        : mortgagePreapproval === "yes"
                          ? "Yes"
                          : "No"}
                  </div>
                </div>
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
              onClick={() => {
                setIsEditing(true);
                setIssues([]);
                setNotice("");
              }}
              className="primary-action sm:w-auto sm:px-6"
            >
              Edit Preferences
            </button>
            <button
              type="button"
              onClick={() => navigate({ to: "/onboarding/location" })}
              className="min-h-[48px] rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
            >
              Next: Preferred Location →
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-8 rounded-2xl border border-border bg-card p-6 shadow-xs md:p-8"
        >
        <div className="border-b border-border pb-2 text-xs font-bold uppercase tracking-widest text-primary">
          01 · Buyer Profile
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label className="mb-2 block text-sm font-semibold">
              1. Are you buying as an individual or a company?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["individual", "Individual"],
                  ["company", "Company"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setBuyingAs(val)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold ${
                    buyingAs === val
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold">
              2. Is this your first time buying a property?
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["yes", "Yes"],
                  ["no", "No"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFirstTimeBuyer(val)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold ${
                    firstTimeBuyer === val
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border-b border-border pb-2 pt-2 text-xs font-bold uppercase tracking-widest text-primary">
          02 · Property &amp; Budget Criteria (USD)
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">
            3. What type of property are you looking for? (Select one or more)
          </label>
          <div className="flex flex-wrap gap-2">
            {BUYER_PROPERTY_TYPES.map((type) => {
              const selected = propertyTypes.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleArrayValue(propertyTypes, type, setPropertyTypes)}
                  className={`min-h-[42px] rounded-xl border px-3.5 text-xs font-semibold ${
                    selected
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {type}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="minBudgetUsd" className="mb-2 block text-sm font-semibold">
              4. Minimum budget (USD)
            </label>
            <input
              id="minBudgetUsd"
              type="number"
              min={0}
              step={5000}
              value={minBudgetUsd}
              onChange={(e) => setMinBudgetUsd(e.target.value)}
              className="form-input"
              required
            />
          </div>
          <div>
            <label htmlFor="maxBudgetUsd" className="mb-2 block text-sm font-semibold">
              5. Maximum budget (USD)
            </label>
            <input
              id="maxBudgetUsd"
              type="number"
              min={0}
              step={5000}
              value={maxBudgetUsd}
              onChange={(e) => setMaxBudgetUsd(e.target.value)}
              className="form-input"
              required
            />
          </div>
        </div>

        <div>
          <label className="mb-2 block text-sm font-semibold">
            6. What property condition would you accept?
          </label>
          <div className="flex flex-wrap gap-2">
            {BUYER_CONDITIONS.map((cond) => {
              const selected = acceptableConditions.includes(cond);
              return (
                <button
                  key={cond}
                  type="button"
                  onClick={() =>
                    toggleArrayValue(acceptableConditions, cond, setAcceptableConditions)
                  }
                  className={`min-h-[42px] rounded-xl border px-3.5 text-xs font-semibold ${
                    selected
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {cond}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          <div>
            <label htmlFor="bedroomsPref" className="mb-2 block text-sm font-semibold">
              7. Preferred bedrooms
            </label>
            <select
              id="bedroomsPref"
              value={bedroomsPreference}
              onChange={(e) => setBedroomsPreference(e.target.value)}
              className="form-input"
            >
              {BUYER_BEDROOM_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bathroomsPref" className="mb-2 block text-sm font-semibold">
              8. Preferred bathrooms
            </label>
            <select
              id="bathroomsPref"
              value={bathroomsPreference}
              onChange={(e) => setBathroomsPreference(e.target.value)}
              className="form-input"
            >
              {BUYER_BATHROOM_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sizePref" className="mb-2 block text-sm font-semibold">
              9. Preferred property size
            </label>
            <select
              id="sizePref"
              value={sizePreference}
              onChange={(e) => setSizePreference(e.target.value)}
              className="form-input"
            >
              {BUYER_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-b border-border pb-2 pt-2 text-xs font-bold uppercase tracking-widest text-primary">
          03 · Purchase &amp; Financing Preferences
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          <div>
            <label htmlFor="purchaseMethod" className="mb-2 block text-sm font-semibold">
              10. How do you plan to purchase?
            </label>
            <select
              id="purchaseMethod"
              value={purchaseMethod}
              onChange={(e) =>
                setPurchaseMethod(
                  e.target.value as "cash" | "financing" | "both" | "not_sure",
                )
              }
              className="form-input"
            >
              <option value="cash">Cash</option>
              <option value="financing">Financing</option>
              <option value="both">Both</option>
              <option value="not_sure">Not sure yet</option>
            </select>
          </div>
          <div>
            <label htmlFor="fundsAvailable" className="mb-2 block text-sm font-semibold">
              11. Funds currently available?
            </label>
            <select
              id="fundsAvailable"
              value={fundsAvailable}
              onChange={(e) =>
                setFundsAvailable(e.target.value as "yes" | "no" | "prefer_not_to_say")
              }
              className="form-input"
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </select>
          </div>
          <div>
            <label htmlFor="mortgagePreapproval" className="mb-2 block text-sm font-semibold">
              12. Mortgage pre-approval?
            </label>
            <select
              id="mortgagePreapproval"
              value={mortgagePreapproval}
              onChange={(e) =>
                setMortgagePreapproval(
                  e.target.value as "yes" | "no" | "not_applicable" | "in_progress",
                )
              }
              className="form-input"
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
              <option value="not_applicable">Not applicable</option>
              <option value="in_progress">In progress</option>
            </select>
          </div>
        </div>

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
            {saving ? "Saving..." : "Save Buyer Preferences"}
          </button>
          {hasSavedPreferences && (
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
            onClick={() => navigate({ to: "/onboarding/location" })}
            className="min-h-[48px] rounded-xl border border-border px-5 text-sm font-semibold hover:bg-muted"
          >
            Next: Preferred Location →
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
