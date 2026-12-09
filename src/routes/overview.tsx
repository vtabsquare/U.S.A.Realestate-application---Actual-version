import { useEffect, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowDown, ArrowRight, Building2, MapPin, ShieldCheck, Smartphone } from "lucide-react";

import { RevealBlock } from "@/components/motion-primitives";

export const Route = createFileRoute("/overview")({
  head: () => ({
    meta: [
      { title: "How OpenBid Works | US Real Estate Auction Discovery" },
      {
        name: "description",
        content:
          "Discover US auction properties matched to your buyer profile and preferred radius, with manual government ID verification.",
      },
    ],
  }),
  component: OverviewPage,
});

const SHOWCASE_ARCHETYPES = [
  {
    type: "Single-Family Homes",
    tag: "DEMO ARCHETYPE",
    caption: "Craftsman, ranch, and suburban residences across US metros.",
    image: "/demo-properties/single-family.svg",
  },
  {
    type: "Multifamily Assets",
    tag: "DEMO ARCHETYPE",
    caption: "Duplexes and fourplexes filtered by USD budget and condition.",
    image: "/demo-properties/multifamily.svg",
  },
  {
    type: "Urban Townhouses",
    tag: "DEMO ARCHETYPE",
    caption: "Attached townhomes ranked by distance from your saved area.",
    image: "/demo-properties/townhouse.svg",
  },
  {
    type: "Modern Condominiums",
    tag: "DEMO ARCHETYPE",
    caption: "City-center residences with clear status and schedule visibility.",
    image: "/demo-properties/condo.svg",
  },
  {
    type: "Commercial & Industrial",
    tag: "DEMO ARCHETYPE",
    caption: "Retail lots and warehouses with transparent spec placeholders.",
    image: "/demo-properties/commercial.svg",
  },
  {
    type: "Vacant Land Parcels",
    tag: "DEMO ARCHETYPE",
    caption: "Acreage opportunities matched to your preferred US states.",
    image: "/demo-properties/land.svg",
  },
];

function OverviewPage() {
  const heroBgRef = useRef<HTMLDivElement | null>(null);
  const horizontalSectionRef = useRef<HTMLElement | null>(null);
  const horizontalTrackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    gsap.registerPlugin(ScrollTrigger);

    const mm = gsap.matchMedia();

    mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
      if (heroBgRef.current) {
        gsap.to(heroBgRef.current, {
          yPercent: 14,
          ease: "none",
          scrollTrigger: {
            trigger: heroBgRef.current,
            start: "top top",
            end: "bottom top",
            scrub: true,
          },
        });
      }

      if (horizontalSectionRef.current && horizontalTrackRef.current) {
        const track = horizontalTrackRef.current;
        const getScrollDistance = () => Math.max(0, track.scrollWidth - window.innerWidth + 96);

        gsap.to(track, {
          x: () => -getScrollDistance(),
          ease: "none",
          scrollTrigger: {
            trigger: horizontalSectionRef.current,
            pin: true,
            scrub: 0.8,
            end: () => `+=${getScrollDistance()}`,
            invalidateOnRefresh: true,
          },
        });
      }
    });

    return () => {
      mm.revert();
    };
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Floating Editorial Header */}
      <header className="sticky top-0 z-40 border-b border-border/80 bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="text-xl font-bold tracking-tight text-primary">
            OpenBid
          </Link>
          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-border px-4 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
            >
              Sign in
            </Link>
            <Link
              to="/agent-onboarding"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-brand-deep"
            >
              Create account
            </Link>
          </div>
        </div>
      </header>

      {/* 1. Cinematic Full-Screen Hero */}
      <section className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden bg-brand-deep text-primary-foreground">
        <div
          ref={heroBgRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage:
              "radial-gradient(circle at 80% 20%, oklch(0.73 0.125 76 / 0.28), transparent 42%), radial-gradient(circle at 20% 80%, oklch(0.68 0.14 242 / 0.28), transparent 48%), linear-gradient(135deg, oklch(0.24 0.065 255), oklch(0.16 0.045 255))",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
          }}
        />

        <div className="relative z-10 mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-gold">
              US Real Estate Auction Discovery · Web &amp; Android
            </p>
            <h1 className="font-display mt-4 text-4xl font-semibold leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">
              Architectural clarity for US auction property discovery.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-primary-foreground/80 sm:text-lg">
              Built for discerning buyers and portfolio sellers. Every account is manually verified
              via government ID before accessing clearly labelled demonstration auction inventory.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                to="/agent-onboarding"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-gold px-6 text-sm font-bold text-brand-deep shadow-lg transition-transform hover:-translate-y-0.5"
              >
                Begin Onboarding
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-[48px] items-center rounded-xl border border-white/25 bg-white/10 px-6 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20"
              >
                Sign in to account
              </Link>
            </div>
          </motion.div>

          {/* Editorial Hero Showcase Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-md"
          >
            <div className="overflow-hidden rounded-2xl bg-white">
              <img
                src="/demo-properties/single-family.svg"
                alt="Demo Single-Family Auction Residence"
                className="h-56 w-full object-cover"
              />
            </div>
            <div className="mt-4 flex items-center justify-between gap-2 text-xs">
              <span className="rounded-full bg-brand-blue/25 px-3 py-1 font-semibold text-white">
                DEMO DATA · Sample Inventory
              </span>
              <span className="text-primary-foreground/75">Manual ID Review Required</span>
            </div>
            <p className="mt-2.5 text-sm text-primary-foreground/90">
              Matched by US state, city/ZIP or private GPS radius, USD budget, and property type.
            </p>
          </motion.div>
        </div>

        <a
          href="#how-it-works"
          className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary-foreground/70 hover:text-white md:inline-flex"
        >
          Explore workflow <ArrowDown className="h-3.5 w-3.5" />
        </a>
      </section>

      {/* 2. Sticky Editorial Narrative Section */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-start">
          <div className="lg:sticky lg:top-24">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
              The OpenBid Standard
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold leading-tight text-foreground sm:text-4xl">
              Trustworthy verification before discovery.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Unlike open listing feeds, OpenBid separates identity verification, buyer/seller
              profiling, and property discovery behind strict PostgreSQL row-level security.
            </p>
          </div>

          <div className="space-y-6">
            {[
              {
                icon: ShieldCheck,
                step: "01",
                title: "Manual Government ID Review",
                body: "Upload one of five accepted US government IDs to private encrypted storage. Every submission starts as Pending Review and is manually inspected by an authorized administrator.",
              },
              {
                icon: Building2,
                step: "02",
                title: "Buyer, Seller & Both Questionnaires",
                body: "Buyers record USD budget ranges, property types, and purchase preferences. Sellers document their business profile and portfolio intent without creating unverified listings.",
              },
              {
                icon: MapPin,
                step: "03",
                title: "Private US Location & Radius Matching",
                body: "Choose manual US state/city/ZIP entry or opt in to device GPS reverse-geocoding. Coordinates and search radius remain strictly private.",
              },
              {
                icon: Smartphone,
                step: "04",
                title: "One Account Across Web & Android",
                body: "Use the responsive web app, install it as an Android PWA, or run the native Android package — all backed by the same Supabase database and Brevo notifications.",
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <RevealBlock key={item.step} delay={idx * 0.05}>
                  <div className="rounded-2xl border border-border bg-card p-6 transition-shadow hover:shadow-md sm:p-8">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-surface-blue text-primary">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-xs font-bold tracking-widest text-muted-foreground">
                        {item.step}
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-semibold text-foreground">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                </RevealBlock>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Controlled Horizontal Showcase (Pinned on Desktop, Touch-Swipeable on Mobile) */}
      <section
        ref={horizontalSectionRef}
        className="overflow-hidden border-y border-border bg-surface-soft py-16 lg:py-20"
      >
        <div className="mx-auto mb-8 max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Curated Discovery Categories
          </p>
          <h2 className="font-display mt-2 text-3xl font-semibold text-foreground sm:text-4xl">
            Every property archetype, clearly labelled.
          </h2>
        </div>

        <div
          ref={horizontalTrackRef}
          className="flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-4 sm:px-6 lg:overflow-visible lg:px-12"
        >
          {SHOWCASE_ARCHETYPES.map((card) => (
            <article
              key={card.type}
              className="w-[82vw] max-w-[340px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-transform duration-300 hover:-translate-y-1 sm:w-[320px]"
            >
              <div className="relative h-44 bg-surface-soft">
                <img
                  src={card.image}
                  alt={card.type}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-3 top-3 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-primary-foreground">
                  {card.tag}
                </span>
              </div>
              <div className="p-5">
                <h3 className="text-base font-semibold text-foreground">{card.type}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {card.caption}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 4. MVP Transparency Footer */}
      <footer className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-2xl">
              <strong className="text-foreground">MVP Scope Transparency:</strong> This release is a
              property discovery and onboarding marketplace using clearly labelled demonstration
              property inventory. Live bidding, payments, escrow, contracts, buyer-seller chat, and
              seller listing submission are excluded from this MVP.
            </div>
            <Link
              to="/agent-onboarding"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-brand-deep"
            >
              Create Account →
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
