import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/lib/auth-context";
import {
  SELLER_BUSINESS_PROPERTY_TYPES,
  SELLER_COUNT_RANGES,
  SELLER_PORTFOLIO_PROPERTY_TYPES,
  SELLER_RELATIONSHIPS,
  sellerQuestionnaireSchema,
} from "@/lib/marketplace-schemas";
import { normalizeUsStateCode } from "@/lib/auth-form-schemas";
import { getSupabaseClient } from "@/lib/supabase";
import { US_STATES } from "@/lib/us-states";
import type { SellerPortfolioProfile, SellerProfile } from "@/types/database";

export const Route = createFileRoute("/onboarding/seller")({
  head: () => ({
    meta: [{ title: "Seller & Portfolio Questionnaire | OpenBid" }],
  }),
  component: SellerQuestionnairePage,
});

function SellerQuestionnairePage() {
  return (
    <AuthGuard
      title="Seller & Portfolio Questionnaire"
      subtitle="Share your business profile and portfolio overview. These answers save to your profile only and do not create listings or auctions."
      requiredStage="questionnaire"
    >
      <SellerQuestionnaireContent />
    </AuthGuard>
  );
}

function SellerQuestionnaireContent() {
  const { user, profile, isSellerCapable, isBuyerCapable, refreshUserData } = useAuth();

  // Section A
  const [registeringAs, setRegisteringAs] = useState<"individual" | "company">("individual");
  const [fullName, setFullName] = useState(profile?.full_legal_name ?? "");
  const [companyName, setCompanyName] = useState("");
  const [businessEmail, setBusinessEmail] = useState(profile?.email ?? user?.email ?? "");
  const [associatedWithAuctionCompany, setAssociatedWithAuctionCompany] = useState<"yes" | "no">(
    "no",
  );
  const [propertyTypes, setPropertyTypes] = useState<string[]>(["Residential"]);
  const [operatingStates, setOperatingStates] = useState<string[]>(["TX"]);

  // Section B
  const [hasAvailableProperties, setHasAvailableProperties] = useState<
    "yes" | "no" | "planning"
  >("planning");
  const [propertyCountRange, setPropertyCountRange] = useState("1");
  const [relationshipToProperties, setRelationshipToProperties] = useState("Property owner");
  const [portfolioPropertyTypes, setPortfolioPropertyTypes] = useState<string[]>([
    "Single-family residential",
  ]);
  const [scheduledForAuction, setScheduledForAuction] = useState<
    "yes" | "no" | "some" | "not_yet"
  >("not_yet");
  const [portfolioStates, setPortfolioStates] = useState<string[]>(["TX"]);
  const [requestOnboardingContact, setRequestOnboardingContact] = useState<"yes" | "no">("yes");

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
      supabase.from("seller_profiles").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("seller_portfolio_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    ]).then(([spRes, portRes]) => {
      const sp = spRes.data as SellerProfile | null;
      const port = portRes.data as SellerPortfolioProfile | null;

      if (sp) {
        setRegisteringAs(sp.registering_as);
        setFullName(sp.full_name);
        setCompanyName(sp.company_name ?? "");
        setBusinessEmail(sp.business_email);
        setAssociatedWithAuctionCompany(sp.associated_with_auction_company);
        if (sp.property_types.length > 0) setPropertyTypes(sp.property_types);
        if (sp.operating_states.length > 0) setOperatingStates(sp.operating_states);
      } else if (profile) {
        setFullName(profile.full_legal_name ?? profile.display_name ?? "");
        setBusinessEmail(profile.email);
        // Default operating state to the state enrolled at registration.
        const enrolledStateCode = normalizeUsStateCode(profile.preferences?.state_code);
        if (enrolledStateCode) setOperatingStates([enrolledStateCode]);
      }

      if (port) {
        setHasAvailableProperties(port.has_available_properties);
        if (port.property_count_range) setPropertyCountRange(port.property_count_range);
        if (port.relationship_to_properties) {
          setRelationshipToProperties(port.relationship_to_properties);
        }
        if (port.portfolio_property_types.length > 0) {
          setPortfolioPropertyTypes(port.portfolio_property_types);
        }
        if (port.scheduled_for_auction) {
          setScheduledForAuction(
            port.scheduled_for_auction as "yes" | "no" | "some" | "not_yet",
          );
        }
        if (port.portfolio_states.length > 0) setPortfolioStates(port.portfolio_states);
        setRequestOnboardingContact(port.request_onboarding_contact);
      } else {
        const enrolledStateCode = normalizeUsStateCode(profile?.preferences?.state_code);
        if (enrolledStateCode) setPortfolioStates([enrolledStateCode]);
      }
      const saved = Boolean(sp || port);
      setHasSavedPreferences(saved);
      setIsEditing(!saved);
      setLoadingInitial(false);
    });
  }, [user, profile]);

  if (!isSellerCapable) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">
          Your account is set to Buyer only. Complete the Buyer questionnaire instead.
        </p>
        <Link
          to="/onboarding/buyer"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          Go to Buyer Questionnaire
        </Link>
      </div>
    );
  }

  function toggleValue(list: string[], value: string, setter: (next: string[]) => void) {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const skipDetails = hasAvailableProperties !== "yes";

    const parsed = sellerQuestionnaireSchema.safeParse({
      registeringAs,
      fullName,
      companyName: registeringAs === "company" ? companyName : undefined,
      businessEmail,
      associatedWithAuctionCompany,
      propertyTypes,
      operatingStates,
      hasAvailableProperties,
      propertyCountRange: skipDetails ? undefined : propertyCountRange,
      relationshipToProperties: skipDetails ? undefined : relationshipToProperties,
      portfolioPropertyTypes: skipDetails ? [] : portfolioPropertyTypes,
      scheduledForAuction: skipDetails ? undefined : scheduledForAuction,
      portfolioStates: skipDetails ? [] : portfolioStates,
      requestOnboardingContact,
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
      const [spErr, portErr] = await Promise.all([
        supabase.from("seller_profiles").upsert({
          user_id: user.id,
          registering_as: parsed.data.registeringAs,
          full_name: parsed.data.fullName,
          company_name: parsed.data.companyName ?? null,
          business_email: parsed.data.businessEmail,
          associated_with_auction_company: parsed.data.associatedWithAuctionCompany,
          property_types: parsed.data.propertyTypes,
          operating_states: parsed.data.operatingStates,
        }),
        supabase.from("seller_portfolio_profiles").upsert({
          user_id: user.id,
          has_available_properties: parsed.data.hasAvailableProperties,
          property_count_range: parsed.data.propertyCountRange ?? null,
          relationship_to_properties: parsed.data.relationshipToProperties ?? null,
          portfolio_property_types: parsed.data.portfolioPropertyTypes,
          scheduled_for_auction: parsed.data.scheduledForAuction ?? null,
          portfolio_states: parsed.data.portfolioStates,
          request_onboarding_contact: parsed.data.requestOnboardingContact,
        }),
      ]);

      if (spErr.error || portErr.error) {
        setIssues([spErr.error?.message || portErr.error?.message || "Failed to save profile."]);
        return;
      }

      await refreshUserData();
      setHasSavedPreferences(true);
      setIsEditing(false);
      setNotice(
        "Seller profile and portfolio preferences saved. No property listings or auctions were created.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (loadingInitial) {
    return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;
  }

  return (
    <div className="space-y-6">
      {isBuyerCapable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-blue px-4 py-3 text-xs">
          <span className="font-semibold text-primary">
            Your account is Both (Buyer & Seller). Complete both sections.
          </span>
          <Link to="/onboarding/buyer" className="font-bold text-primary underline">
            Switch to Buyer Questionnaire →
          </Link>
        </div>
      )}

      <div className="rounded-xl border border-border bg-surface-soft p-4 text-xs text-muted-foreground">
        <strong className="text-foreground">Profile Data Only:</strong> Completing this questionnaire
        saves your self-declared seller and portfolio preferences. Do not enter parcel numbers or
        individual property addresses; listing creation is not part of this MVP.
      </div>

      {hasSavedPreferences && !isEditing ? (
        <div className="space-y-6 rounded-2xl border border-border bg-card p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex rounded-full bg-surface-blue px-3 py-1 text-xs font-semibold text-primary">
                Saved Seller &amp; Portfolio Preferences
              </span>
              <h2 className="mt-2 text-lg font-bold text-foreground">
                {registeringAs === "company" && companyName ? companyName : fullName}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Review your saved seller and portfolio overview below or click Edit Preferences to
                update them.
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
                Part A · Seller Business Profile
              </div>
              <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Registering As</div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                    {registeringAs}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Full Name</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">{fullName}</div>
                </div>
                {registeringAs === "company" && companyName && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground">Company Name</div>
                    <div className="mt-0.5 text-sm font-semibold text-foreground">
                      {companyName}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Business Email</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {businessEmail}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Auction Company Association
                  </div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                    {associatedWithAuctionCompany}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Property Types</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {propertyTypes.join(", ")}
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <div className="text-xs font-medium text-muted-foreground">Operating States</div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {operatingStates.join(", ")}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-widest text-primary">
                Part B · Portfolio Overview
              </div>
              <div className="grid gap-4 rounded-xl border border-border bg-surface-soft p-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Available Properties
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-foreground">
                    {hasAvailableProperties === "yes"
                      ? "Yes"
                      : hasAvailableProperties === "no"
                        ? "No"
                        : "Planning"}
                  </div>
                </div>
                {hasAvailableProperties === "yes" && (
                  <>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground">
                        Property Count Range
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-foreground">
                        {propertyCountRange}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground">Relationship</div>
                      <div className="mt-0.5 text-sm font-semibold text-foreground">
                        {relationshipToProperties}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground">
                        Scheduled for Auction
                      </div>
                      <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                        {scheduledForAuction.replace("_", " ")}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-xs font-medium text-muted-foreground">
                        Portfolio Property Types
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-foreground">
                        {portfolioPropertyTypes.join(", ")}
                      </div>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <div className="text-xs font-medium text-muted-foreground">
                        Portfolio States
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-foreground">
                        {portfolioStates.join(", ")}
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Onboarding Contact Requested
                  </div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-foreground">
                    {requestOnboardingContact}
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
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-8 rounded-2xl border border-border bg-card p-5 md:p-6"
        >
        {/* Part A */}
        <section className="space-y-5">
          <h2 className="border-b border-border pb-2 text-base font-semibold">
            A. Seller &amp; Business Profile
          </h2>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold">
                1. Are you registering as an individual or a company?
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
                    onClick={() => setRegisteringAs(val)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold ${
                      registeringAs === val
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
              <label htmlFor="sellerFullName" className="mb-2 block text-sm font-semibold">
                2. Full name
              </label>
              <input
                id="sellerFullName"
                type="text"
                className="form-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            {registeringAs === "company" && (
              <div>
                <label htmlFor="companyName" className="mb-2 block text-sm font-semibold">
                  3. Company name
                </label>
                <input
                  id="companyName"
                  type="text"
                  className="form-input"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                />
              </div>
            )}

            <div>
              <label htmlFor="businessEmail" className="mb-2 block text-sm font-semibold">
                4. Business email
              </label>
              <input
                id="businessEmail"
                type="email"
                className="form-input"
                value={businessEmail}
                onChange={(e) => setBusinessEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold">
                5. Are you associated with an auction company?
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
                    onClick={() => setAssociatedWithAuctionCompany(val)}
                    className={`min-h-[44px] rounded-xl border text-sm font-semibold ${
                      associatedWithAuctionCompany === val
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

          <div>
            <label className="mb-2 block text-sm font-semibold">
              6. What types of properties do you deal with?
            </label>
            <div className="flex flex-wrap gap-2">
              {SELLER_BUSINESS_PROPERTY_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleValue(propertyTypes, type, setPropertyTypes)}
                  className={`min-h-[40px] rounded-xl border px-3.5 text-xs font-semibold ${
                    propertyTypes.includes(type)
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold">
              7. In which US states or regions do you operate?
            </label>
            <div className="grid max-h-44 grid-cols-3 gap-1.5 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-6">
              {US_STATES.map((st) => (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => toggleValue(operatingStates, st.code, setOperatingStates)}
                  className={`min-h-[34px] rounded-lg border px-2 text-xs font-semibold ${
                    operatingStates.includes(st.code)
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-transparent bg-surface-soft text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {st.code}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Part B */}
        <section className="space-y-5">
          <h2 className="border-b border-border pb-2 text-base font-semibold">
            B. Seller Property-Portfolio Profile
          </h2>

          <div>
            <label className="mb-2 block text-sm font-semibold">
              8. Do you currently have properties to make available for auction through this
              platform?
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ["yes", "Yes"],
                  ["no", "No"],
                  ["planning", "Not yet, but planning to"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setHasAvailableProperties(val)}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold ${
                    hasAvailableProperties === val
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {hasAvailableProperties === "yes" && (
            <div className="space-y-5 rounded-xl border border-border bg-surface-soft p-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <label htmlFor="propCount" className="mb-1.5 block text-xs font-semibold">
                    9. Approx. properties represented
                  </label>
                  <select
                    id="propCount"
                    value={propertyCountRange}
                    onChange={(e) => setPropertyCountRange(e.target.value)}
                    className="form-input"
                  >
                    {SELLER_COUNT_RANGES.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="propRelationship" className="mb-1.5 block text-xs font-semibold">
                    10. Relationship to properties
                  </label>
                  <select
                    id="propRelationship"
                    value={relationshipToProperties}
                    onChange={(e) => setRelationshipToProperties(e.target.value)}
                    className="form-input"
                  >
                    {SELLER_RELATIONSHIPS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="schedAuction" className="mb-1.5 block text-xs font-semibold">
                    12. Currently scheduled for auction?
                  </label>
                  <select
                    id="schedAuction"
                    value={scheduledForAuction}
                    onChange={(e) =>
                      setScheduledForAuction(
                        e.target.value as "yes" | "no" | "some" | "not_yet",
                      )
                    }
                    className="form-input"
                  >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                    <option value="some">Some are scheduled</option>
                    <option value="not_yet">Not yet</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold">
                  11. Portfolio property types currently available
                </label>
                <div className="flex flex-wrap gap-2">
                  {SELLER_PORTFOLIO_PROPERTY_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() =>
                        toggleValue(portfolioPropertyTypes, type, setPortfolioPropertyTypes)
                      }
                      className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold ${
                        portfolioPropertyTypes.includes(type)
                          ? "border-primary bg-surface-blue text-primary"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold">
                  13. US states where these properties are located
                </label>
                <div className="grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto rounded-xl border border-border bg-card p-3 sm:grid-cols-6">
                  {US_STATES.map((st) => (
                    <button
                      key={st.code}
                      type="button"
                      onClick={() => toggleValue(portfolioStates, st.code, setPortfolioStates)}
                      className={`min-h-[34px] rounded-lg border px-2 text-xs font-semibold ${
                        portfolioStates.includes(st.code)
                          ? "border-primary bg-surface-blue text-primary"
                          : "border-transparent bg-surface-soft text-muted-foreground"
                      }`}
                    >
                      {st.code}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="mb-2 block text-sm font-semibold">
              14. Would you like the platform team to contact you about future seller onboarding?
            </label>
            <div className="grid max-w-xs grid-cols-2 gap-2">
              {(
                [
                  ["yes", "Yes"],
                  ["no", "No"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRequestOnboardingContact(val)}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold ${
                    requestOnboardingContact === val
                      ? "border-primary bg-surface-blue text-primary"
                      : "border-border bg-background text-muted-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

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
            {saving ? "Saving..." : "Save Seller Profile & Portfolio"}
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
        </div>
      </form>
      )}
    </div>
  );
}
