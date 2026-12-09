import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AnimatePresence, motion, useScroll, useSpring } from "framer-motion";
import {
  ArrowDown,
  ArrowRight,
  Building2,
  CheckCheck,
  Layers,
  MapPin,
  Pause,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";

import { RevealBlock } from "@/components/motion-primitives";
import { RegionalHeroStatsView, useRegionalAdData } from "@/components/regional-ad-section";
import { useAuth } from "@/lib/auth-context";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "OpenBid | Institutional U.S. Real Estate Auction Discovery" },
      {
        name: "description",
        content:
          "Prime U.S. real estate auction discovery with manual government ID verification, tailored buyer & seller profiles, and Web + Android access.",
      },
    ],
  }),
  component: InstitutionalLandingPage,
});

const HERO_REEL = [
  { src: "/images/hero-residence.jpg", alt: "Modern architectural residence at twilight" },
  { src: "/images/villa-sunset.jpg", alt: "Luxury coastal estate at sunset" },
  { src: "/images/interior-values.jpg", alt: "Contemporary architectural interior" },
];

const LIFECYCLE_STAGES = [
  {
    title: "Account & Brevo OTP Verification",
    text: "Register as Buyer, Seller, or Both without phone numbers. Verified via Brevo REST API OTP before onboarding.",
    icon: UserCheck,
  },
  {
    title: "Manual Government ID Review",
    text: "Upload one of five accepted US IDs to private encrypted storage. Authorized admins inspect short-lived signed URLs.",
    icon: ShieldCheck,
  },
  {
    title: "Linear Questionnaires & Location",
    text: "Unlock Buyer (12Q), Seller (7+7Q), and private US state/city/ZIP or GPS radius matching in strict sequential order.",
    icon: Building2,
  },
  {
    title: "Verified Property Discovery",
    text: "Browse clearly labelled DEMO auction inventory matched to your budget, property type, and US search radius.",
    icon: CheckCheck,
  },
];

const DEMO_PREVIEW_LISTINGS = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    title: "Oakridge Craftsman Single-Family (DEMO)",
    city: "Austin",
    state: "TX",
    zip: "78704",
    type: "Single-family home",
    bid: "$285,000",
    beds: "3 bd · 2.5 ba · 1,940 sq ft",
    status: "Active",
    image: "/images/hero-residence.jpg",
  },
  {
    id: "10000000-0000-4000-8000-000000000004",
    title: "Desert Foothills Ranch Home (DEMO)",
    city: "Phoenix",
    state: "AZ",
    zip: "85016",
    type: "Single-family home",
    bid: "$315,000",
    beds: "4 bd · 2.0 ba · 2,180 sq ft",
    status: "Active",
    image: "/images/villa-sunset.jpg",
  },
  {
    id: "10000000-0000-4000-8000-000000000006",
    title: "Peachtree Modern Condo Unit (DEMO)",
    city: "Atlanta",
    state: "GA",
    zip: "30309",
    type: "Condo",
    bid: "$195,000",
    beds: "2 bd · 2.0 ba · 1,120 sq ft",
    status: "Upcoming",
    image: "/images/interior-values.jpg",
  },
];

function ArchitecturalBlueprintOverlay() {
  return (
    <svg
      className="hero-svg-overlay"
      viewBox="0 0 1200 700"
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g opacity="0.28" stroke="url(#archGrad)" strokeWidth="1">
        <path d="M720 620 V260 L840 210 V620" />
        <path d="M840 620 V150 L980 110 V620" />
        <path d="M980 620 V230 L1110 270 V620" />
        <line x1="680" y1="620" x2="1160" y2="620" />
        <line x1="720" y1="340" x2="840" y2="310" strokeDasharray="4 4" />
        <line x1="840" y1="240" x2="980" y2="210" strokeDasharray="4 4" />
        <line x1="840" y1="360" x2="980" y2="335" strokeDasharray="4 4" />
        <line x1="980" y1="340" x2="1110" y2="365" strokeDasharray="4 4" />
      </g>
      {[
        { cx: 840, cy: 210, delay: "0s" },
        { cx: 980, cy: 110, delay: "0.7s" },
        { cx: 840, cy: 150, delay: "1.4s" },
        { cx: 1110, cy: 270, delay: "2.1s" },
      ].map((node, i) => (
        <g key={i}>
          <circle cx={node.cx} cy={node.cy} r="3.5" fill="#c4b5fd" opacity="0.9" />
          <circle
            cx={node.cx}
            cy={node.cy}
            r="12"
            stroke="#c4b5fd"
            strokeWidth="1"
            opacity="0.35"
            className="hero-node-pulse"
            style={{ animationDelay: node.delay }}
          />
        </g>
      ))}
      <defs>
        <linearGradient
          id="archGrad"
          x1="720"
          y1="110"
          x2="1110"
          y2="620"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#c4b5fd" stopOpacity="0.85" />
          <stop offset="0.55" stopColor="#a855f7" stopOpacity="0.55" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0.05" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function InstitutionalLandingPage() {
  const { user, isAdmin } = useAuth();
  const regionalData = useRegionalAdData();
  const [heroMode, setHeroMode] = useState<"landing" | "regional_stats">("landing");
  const [heroPaused, setHeroPaused] = useState(false);
  const [reelIdx, setReelIdx] = useState(0);
  const [pointerOffset, setPointerOffset] = useState({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 160, damping: 28, restDelta: 0.001 });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setReelIdx((prev) => (prev + 1) % HERO_REEL.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user) {
      setHeroMode("landing");
      return;
    }
    if (heroPaused) return;
    const switcher = window.setInterval(() => {
      setHeroMode((prev) => (prev === "landing" ? "regional_stats" : "landing"));
    }, 5000);
    return () => window.clearInterval(switcher);
  }, [user, heroPaused]);

  function scrollToMarketplace() {
    document.getElementById("marketplace-section")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  const filteredPreview = DEMO_PREVIEW_LISTINGS.filter((item) => {
    const q = appliedSearch.trim().toLowerCase();
    if (!q) return true;
    return `${item.title} ${item.city} ${item.state} ${item.zip} ${item.type}`
      .toLowerCase()
      .includes(q);
  });

  const tickerItems = [
    { label: "IDENTITY VERIFICATION", value: "MANUAL ADMIN REVIEW" },
    { label: "DEMO INVENTORY", value: "12 US SAMPLE ASSETS" },
    { label: "STORAGE", value: "PRIVATE ENCRYPTED BUCKET" },
    { label: "EMAIL ENGINE", value: "BREVO REST API OTP" },
    { label: "SECURITY POSTURE", value: "POSTGRESQL RLS ENFORCED" },
    { label: "PLATFORMS", value: "WEB + ANDROID PWA / APK" },
  ];

  const effectiveHeroMode = user ? heroMode : "landing";
  const activeSlide = HERO_REEL[reelIdx] ?? HERO_REEL[0]!;
  const heroBackdropSrc =
    effectiveHeroMode === "regional_stats" && regionalData.heroAd?.image_url
      ? regionalData.heroAd.image_url
      : activeSlide.src;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <motion.div
        className="fixed left-0 right-0 top-0 z-50 h-0.5 origin-left bg-brand-blue"
        style={{ scaleX }}
        aria-hidden="true"
      />

      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-card/90 backdrop-blur-md">
        <div className="flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-primary">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-xs font-extrabold text-primary-foreground">
                OB
              </span>
              <span>OpenBid</span>
            </Link>
            <nav className="hidden items-center gap-1 md:flex" aria-label="Landing navigation">
              <button
                type="button"
                onClick={scrollToMarketplace}
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Marketplace
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {user ? (
              <Link
                to={isAdmin ? "/admin" : "/dashboard"}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
              >
                {isAdmin ? "Admin Review" : "Open Dashboard"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground hover:bg-muted"
                >
                  Sign in
                </Link>
                <Link
                  to="/agent-onboarding"
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
                >
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Full-Bleed Institutional Architectural Hero */}
        <section
          className="hero-doppel"
          onMouseLeave={() => {
            setPointerOffset({ x: 0, y: 0 });
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 18;
            const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 12;
            setPointerOffset({ x: -nx, y: -ny });
          }}
        >
          <div
            className="hero-bg-cinema"
            aria-hidden="true"
            style={{
              transform: `translate3d(${pointerOffset.x}px, ${pointerOffset.y}px, 0) scale(1.04)`,
              transition: "transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <AnimatePresence mode="sync">
              <motion.img
                key={heroBackdropSrc}
                src={heroBackdropSrc}
                alt=""
                className="hero-doppel-bg-img"
                initial={{ opacity: 0, scale: 1.06 }}
                animate={{ opacity: 0.62, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.1 }}
              />
            </AnimatePresence>
          </div>
          <div className="hero-doppel-scrim" aria-hidden="true" />
          <div className="hero-blueprint-grid" aria-hidden="true" />
          <div className="hero-scanline" aria-hidden="true" />
          <ArchitecturalBlueprintOverlay />

          <div className="hero-doppel-inner">
            {/* 5-Second Animated Stage Switcher (signed-in users only) */}
            {user && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/55 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => setHeroMode("landing")}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      effectiveHeroMode === "landing"
                        ? "bg-primary text-white shadow-sm"
                        : "text-slate-200 hover:text-white"
                    }`}
                  >
                    Platform Overview
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroMode("regional_stats")}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      effectiveHeroMode === "regional_stats"
                        ? "bg-primary text-white shadow-sm"
                        : "text-slate-200 hover:text-white"
                    }`}
                  >
                    {regionalData.activeStateName} Market &amp; Stats
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroPaused((p) => !p)}
                    aria-label={heroPaused ? "Resume 5-second rotation" : "Pause 5-second rotation"}
                    className="grid h-7 w-7 place-items-center rounded-full text-slate-200 hover:bg-white/10 hover:text-white"
                  >
                    {heroPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <AnimatePresence mode="wait">
              {effectiveHeroMode === "regional_stats" ? (
                <RegionalHeroStatsView key="regional_stats" data={regionalData} />
              ) : (
                <motion.div
                  key="landing"
                  initial={{ opacity: 0, y: 18, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -16, scale: 0.985 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-1 flex-col justify-between"
                >
                  <div className="max-w-3xl pt-2">
                    <motion.div
                      className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-violet-200 backdrop-blur"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45 }}
                    >
                      <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                      <span>OpenBid Institutional Portal</span>
                      <span>·</span>
                      <span>U.S. Real Estate Auction Discovery</span>
                    </motion.div>

                    <motion.h1
                      className="hero-doppel-title"
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.58, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                    >
                      Prime Real Estate,{" "}
                      <span className="hero-title-accent-animated">Verified &amp; Matched</span> with
                      Institutional Precision.
                    </motion.h1>

                    <div className="flex items-center gap-2">
                      {HERO_REEL.map((slide, i) => (
                        <button
                          key={slide.src}
                          type="button"
                          aria-label={`Show architectural scene ${i + 1}`}
                          onClick={() => setReelIdx(i)}
                          className={`h-2 rounded-full transition-all ${
                            i === reelIdx ? "w-8 bg-violet-400" : "w-2 bg-white/40 hover:bg-white/70"
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="hero-doppel-bottom">
                    <motion.div
                      className="flex flex-wrap items-end gap-8"
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.55, delay: 0.14 }}
                    >
                      <div>
                        <div className="text-3xl font-bold tracking-tight text-white">12</div>
                        <div className="mt-1 text-xs font-semibold text-violet-200">Demo Properties</div>
                        <div className="text-[11px] text-slate-300/70">Clearly labelled samples</div>
                      </div>
                      <div>
                        <div className="text-3xl font-bold tracking-tight text-white">Manual</div>
                        <div className="mt-1 text-xs font-semibold text-violet-200">ID Verification</div>
                        <div className="text-[11px] text-slate-300/70">Authorized admin review</div>
                      </div>
                      <div>
                        <div className="text-3xl font-bold tracking-tight text-white">100%</div>
                        <div className="mt-1 text-xs font-semibold text-violet-200">RLS Governed</div>
                        <div className="text-[11px] text-slate-300/70">Web + Android synced</div>
                      </div>
                    </motion.div>

                    <motion.div
                      className="flex flex-col gap-3.5"
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.55, delay: 0.18 }}
                    >
                      <p className="text-sm leading-relaxed text-slate-200/90">
                        From Brevo OTP registration and private government ID verification to buyer/seller
                        criteria and US radius discovery — unified across web and Android.
                      </p>

                      <form
                        className="flex items-center gap-2 rounded-full border border-white/20 bg-white/10 p-1.5 backdrop-blur"
                        onSubmit={(e) => {
                          e.preventDefault();
                          setAppliedSearch(searchQuery);
                          scrollToMarketplace();
                        }}
                      >
                        <Search className="ml-3 h-4 w-4 shrink-0 text-violet-200" />
                        <input
                          className="min-w-0 flex-1 bg-transparent px-2 text-sm text-white placeholder:text-slate-300/75 focus:outline-none"
                          aria-label="Search demo properties by city, state, or type"
                          placeholder="Search Austin, Phoenix, Condo..."
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="min-h-[36px] rounded-full bg-white px-4 text-xs font-bold text-slate-900 hover:bg-slate-100"
                        >
                          Search
                        </button>
                      </form>

                      <div className="flex flex-wrap items-center gap-3">
                        <button type="button" className="hero-pill-cta" onClick={scrollToMarketplace}>
                          <span>Explore Marketplace</span>
                          <span
                            className="grid h-7 w-7 place-items-center rounded-full bg-white text-primary"
                            aria-hidden="true"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </span>
                        </button>

                        <Link
                          to="/agent-onboarding"
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur hover:bg-white/20"
                        >
                          <span>Create Account</span>
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Live Telemetry Ticker */}
        <div className="market-ticker" aria-label="Platform architecture telemetry">
          <div className="market-ticker-track">
            {[...tickerItems, ...tickerItems].map((item, idx) => (
              <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
                <span className="opacity-70">{item.label}:</span>
                <span className="ticker-accent">{item.value}</span>
              </span>
            ))}
          </div>
        </div>

        {/* 4-Stage Institutional Lifecycle */}
        <section className="border-b border-border bg-card px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-7xl">
            <RevealBlock>
              <div className="mb-10 grid gap-6 md:grid-cols-2 md:items-end">
                <div>
                  <div className="mb-2 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary">
                    <Layers className="h-3.5 w-3.5" />
                    <span>INSTITUTIONAL ARCHITECTURE</span>
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                    Linear Onboarding from Verification to Discovery
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Every stage unlocks sequentially with server-enforced row-level security, private
                  government ID storage, and unified Web + Android access.
                </p>
              </div>
            </RevealBlock>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {LIFECYCLE_STAGES.map((stage, idx) => {
                const Icon = stage.icon;
                return (
                  <RevealBlock key={stage.title} delay={idx * 0.05}>
                    <div className="flex h-full flex-col justify-between rounded-2xl border border-border bg-card p-5 shadow-xs transition-all hover:-translate-y-1 hover:border-violet-300 hover:shadow-md">
                      <div>
                        <div className="mb-3 flex items-center justify-between">
                          <span className="capability-num">{String(idx + 1).padStart(2, "0")}</span>
                          <span className="grid h-8 w-8 place-items-center rounded-lg border border-violet-200 bg-surface-blue text-primary">
                            <Icon className="h-4 w-4" />
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-foreground">{stage.title}</h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {stage.text}
                        </p>
                      </div>
                    </div>
                  </RevealBlock>
                );
              })}
            </div>
          </div>
        </section>

        {/* Embedded Demo Marketplace Preview */}
        <section
          id="marketplace-section"
          className="bg-gradient-to-b from-surface-soft to-card px-4 py-16 sm:px-6"
        >
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <span className="inline-flex rounded-full border border-violet-200 bg-surface-blue px-3 py-1 text-xs font-bold text-primary">
                  DEMO DATA · Sample Auction Inventory
                </span>
                <h2 className="mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
                  Featured U.S. Discovery Inventory
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Preview sample listings below. Full property matching and radius filtering unlock
                  after completing ID verification and onboarding.
                </p>
              </div>

              <Link
                to={user ? "/properties" : "/register"}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
              >
                {user ? "Open Full Marketplace" : "Register to Unlock Discovery"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {filteredPreview.map((item) => (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-all hover:-translate-y-1 hover:shadow-md"
                >
                  <div className="relative h-48 overflow-hidden bg-surface-soft">
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <span className="absolute left-3 top-3 rounded-full bg-primary/95 px-2.5 py-0.5 text-[11px] font-bold text-primary-foreground">
                      DEMO DATA
                    </span>
                    <span className="absolute right-3 top-3 rounded-full bg-card/95 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                      {item.status}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{item.type}</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-primary">
                          <MapPin className="h-3.5 w-3.5" />
                          {item.city}, {item.state} {item.zip}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-base font-semibold text-foreground">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">{item.beds}</p>
                      <p className="mt-3 text-sm font-bold text-primary">
                        Starting Bid: {item.bid}
                      </p>
                    </div>

                    <Link
                      to={user ? "/properties" : "/register"}
                      className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center rounded-xl border border-border text-xs font-semibold hover:bg-primary hover:text-primary-foreground"
                    >
                      {user ? "View in Marketplace →" : "Create Account to Explore →"}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <footer className="border-t border-border bg-card px-4 py-6 text-xs text-muted-foreground sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <span>OpenBid · Institutional U.S. Real Estate Discovery Platform</span>
            <span>Security-First Architecture · Manual ID Review · Demo Inventory Only</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
