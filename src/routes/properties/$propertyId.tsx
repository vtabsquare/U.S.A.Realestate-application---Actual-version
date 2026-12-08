import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import useEmblaCarousel from "embla-carousel-react";
import { ArrowLeft, ChevronLeft, ChevronRight, Expand, Lock, MapPin, X } from "lucide-react";

import { AuthGuard } from "@/components/auth-guard";
import { PageFade } from "@/components/motion-primitives";
import { useAuth } from "@/lib/auth-context";
import { normalizeUsStateCode } from "@/lib/auth-form-schemas";
import { haversineMiles, isPropertyInEnrolledState } from "@/lib/property-matching";
import { getSupabaseClient } from "@/lib/supabase";
import type { AuctionProperty, UserLocation } from "@/types/database";

export const Route = createFileRoute("/properties/$propertyId")({
  head: () => ({
    meta: [{ title: "Property Details | OpenBid" }],
  }),
  component: PropertyDetailPage,
});

function PropertyDetailPage() {
  return (
    <AuthGuard title="Property Details" subtitle="Demo auction property overview." requiredStage="properties">
      <PropertyDetailContent />
    </AuthGuard>
  );
}

function PropertyDetailContent() {
  const { propertyId } = Route.useParams();
  const { user, profile, isAdmin, canBrowseProperties } = useAuth();
  const enrolledStateCode = normalizeUsStateCode(profile?.preferences?.state_code);
  const [property, setProperty] = useState<AuctionProperty | null>(null);
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: false });

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !user || !canBrowseProperties) {
      setLoading(false);
      return;
    }

    Promise.all([
      supabase
        .from("auction_properties")
        .select("*, property_images(*)")
        .eq("id", propertyId)
        .maybeSingle(),
      supabase.from("user_locations").select("*").eq("user_id", user.id).maybeSingle(),
    ]).then(([propRes, locRes]) => {
      setProperty((propRes.data as AuctionProperty | null) ?? null);
      setLocation((locRes.data as UserLocation | null) ?? null);
      setLoading(false);
    });
  }, [propertyId, user, canBrowseProperties]);

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setActiveIndex(emblaApi.selectedScrollSnap());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    emblaApi.on("select", onSelect);
    return () => {
      emblaApi.off("select", onSelect);
    };
  }, [emblaApi, onSelect]);

  useEffect(() => {
    if (!lightboxOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxOpen(false);
      if (e.key === "ArrowRight") emblaApi?.scrollNext();
      if (e.key === "ArrowLeft") emblaApi?.scrollPrev();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, emblaApi]);

  if (!canBrowseProperties) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm">
        Identity verification is required before viewing property details.{" "}
        <Link to="/onboarding/identity" className="font-semibold text-primary underline">
          View verification status
        </Link>
      </div>
    );
  }

  if (loading) {
    return <div className="h-72 animate-pulse rounded-2xl bg-muted" />;
  }

  if (!property) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">Property record not found.</p>
        <Link to="/properties" className="mt-3 inline-block text-sm font-semibold text-primary">
          ← Back to properties
        </Link>
      </div>
    );
  }

  if (!isAdmin && enrolledStateCode && !isPropertyInEnrolledState(property, enrolledStateCode)) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-6" role="alert">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-amber-700" />
          <h2 className="text-lg font-semibold text-amber-900">Property outside your enrolled state</h2>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-amber-900/80">
          This listing is located in {property.state_code}. Your account is enrolled in{" "}
          <strong>{enrolledStateCode}</strong>, so you can only view auction properties in that
          state.
        </p>
        <Link
          to="/properties"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          ← Back to properties in {enrolledStateCode}
        </Link>
      </div>
    );
  }

  const distance = location
    ? haversineMiles(location.latitude, location.longitude, property.latitude, property.longitude)
    : null;

  const images =
    property.property_images && property.property_images.length > 0
      ? property.property_images
      : [
          {
            id: "fallback-0",
            property_id: property.id,
            image_url: "/demo-properties/single-family.svg",
            alt_text: property.title,
            sort_order: 0,
          },
        ];

  const activeImage = images[activeIndex] ?? images[0]!;

  return (
    <PageFade className="space-y-6">
      <Link
        to="/properties"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Property Discovery
      </Link>

      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-xs">
        {/* Interactive Gallery */}
        <div className="relative bg-surface-soft">
          <div className="overflow-hidden" ref={emblaRef}>
            <div className="flex">
              {images.map((img, idx) => (
                <div key={img.id} className="min-w-0 flex-[0_0_100%]">
                  <img
                    src={img.image_url}
                    alt={img.alt_text || `${property.title} view ${idx + 1}`}
                    loading={idx === 0 ? "eager" : "lazy"}
                    className="h-72 w-full object-cover md:h-96"
                  />
                </div>
              ))}
            </div>
          </div>

          <span className="absolute left-4 top-4 rounded-full bg-primary/95 px-3 py-1 text-xs font-bold text-primary-foreground backdrop-blur">
            {property.source_label || "DEMO DATA"}
          </span>

          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="Open full-screen gallery"
            className="absolute right-4 top-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-card/90 px-3 text-xs font-semibold text-foreground backdrop-blur transition-colors hover:bg-card"
          >
            <Expand className="h-4 w-4" />
            Expand
          </button>

          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => emblaApi?.scrollPrev()}
                className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-foreground shadow hover:bg-card"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => emblaApi?.scrollNext()}
                className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-foreground shadow hover:bg-card"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>

        {images.length > 1 && (
          <div className="flex gap-2 overflow-x-auto border-b border-border bg-surface-soft px-4 py-3">
            {images.map((img, idx) => (
              <button
                key={img.id}
                type="button"
                onClick={() => emblaApi?.scrollTo(idx)}
                className={`h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-opacity ${
                  activeIndex === idx
                    ? "border-primary opacity-100"
                    : "border-transparent opacity-65 hover:opacity-100"
                }`}
              >
                <img
                  src={img.image_url}
                  alt={img.alt_text || `Thumbnail ${idx + 1}`}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}

        <div className="space-y-6 p-6 md:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                {property.property_type} · {property.auction_status}
              </p>
              <h2 className="font-display mt-1.5 text-3xl font-semibold text-foreground">
                {property.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {property.address_line}, {property.city}, {property.state_code} {property.zip_code}
              </p>
            </div>
            {distance != null && (
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-surface-blue px-4 py-2.5 text-sm font-semibold text-primary">
                <MapPin className="h-4 w-4" />
                {distance} miles from saved location
              </div>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-4 rounded-2xl bg-surface-soft p-5 text-sm sm:grid-cols-3 md:grid-cols-5">
            <div>
              <dt className="text-xs text-muted-foreground">Starting Bid</dt>
              <dd className="mt-0.5 font-bold">
                {property.starting_bid_usd != null
                  ? `$${property.starting_bid_usd.toLocaleString()}`
                  : "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Auction Date</dt>
              <dd className="mt-0.5 font-semibold">
                {property.auction_date
                  ? new Date(property.auction_date).toLocaleDateString()
                  : "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Bedrooms</dt>
              <dd className="mt-0.5 font-semibold">
                {property.bedrooms != null ? property.bedrooms : "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Bathrooms</dt>
              <dd className="mt-0.5 font-semibold">
                {property.bathrooms != null ? property.bathrooms : "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Square Feet</dt>
              <dd className="mt-0.5 font-semibold">
                {property.sqft != null ? `${property.sqft.toLocaleString()} sq ft` : "Not provided"}
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="text-sm font-semibold">Property Overview</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {property.summary || "No additional summary provided."}
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
            <strong>Discovery MVP Notice:</strong> This is a demonstration property record. Bidding,
            offers, deposits, contracts, and property appointments are excluded from this MVP.
          </div>
        </div>
      </div>

      {/* Lightbox Modal */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Property image gallery"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <button
            type="button"
            aria-label="Close gallery"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={activeImage.image_url}
            alt={activeImage.alt_text || property.title}
            className="max-h-[85vh] max-w-full rounded-xl bg-white object-contain"
          />
        </div>
      )}
    </PageFade>
  );
}
