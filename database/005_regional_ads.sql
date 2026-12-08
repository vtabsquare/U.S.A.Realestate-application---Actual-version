-- =============================================================================
-- OpenBid US Real Estate Auction Discovery Marketplace
-- 005_regional_ads.sql
-- Region-Personalized Real Estate Advertisements, Verified Market Statistics,
-- Scheduled Sync Logs, and Safe Featured Property RPC.
-- =============================================================================

-- 1. Regional Advertisements
create table if not exists public.regional_advertisements (
  id uuid primary key default gen_random_uuid(),
  state_code text not null,
  city text,
  ad_type text not null default 'hero' check (ad_type in ('hero', 'carousel')),
  headline text not null,
  subheadline text,
  description text not null,
  image_url text not null,
  cta_label text not null default 'Explore Properties',
  cta_url text not null default '/properties',
  priority integer not null default 10,
  is_active boolean not null default true,
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_regional_ads_lookup
  on public.regional_advertisements (state_code, is_active, ad_type, priority);

-- 2. Regional Market Statistics & Facts (with mandatory source + observation_date)
create table if not exists public.regional_market_stats (
  id uuid primary key default gen_random_uuid(),
  state_code text not null,
  city text,
  stat_category text not null check (
    stat_category in (
      'estimated_home_value',
      'median_sale_price',
      'residential_land_value',
      'agricultural_land_value',
      'commercial_land_value',
      'price_trend',
      'appreciation',
      'fact'
    )
  ),
  stat_label text not null,
  stat_value text not null,
  stat_detail text,
  source_name text not null,
  observation_date date not null,
  priority integer not null default 10,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_regional_stats_lookup
  on public.regional_market_stats (state_code, is_active, stat_category, priority);

-- 3. Scheduled Market Data Sync Log
create table if not exists public.regional_data_sync_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_type text not null check (trigger_type in ('scheduled', 'manual')),
  source_name text not null,
  status text not null check (status in ('success', 'partial', 'failed')),
  records_updated integer not null default 0,
  details text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

-- Updated_at triggers (reusing touch_updated_at if present)
do $$
begin
  if exists (select 1 from pg_proc where proname = 'touch_updated_at') then
    drop trigger if exists trg_regional_ads_updated_at on public.regional_advertisements;
    create trigger trg_regional_ads_updated_at
      before update on public.regional_advertisements
      for each row execute function public.touch_updated_at();

    drop trigger if exists trg_regional_stats_updated_at on public.regional_market_stats;
    create trigger trg_regional_stats_updated_at
      before update on public.regional_market_stats
      for each row execute function public.touch_updated_at();
  end if;
end $$;

-- RLS Policies
alter table public.regional_advertisements enable row level security;
alter table public.regional_market_stats enable row level security;
alter table public.regional_data_sync_runs enable row level security;

drop policy if exists "Public read active regional advertisements" on public.regional_advertisements;
create policy "Public read active regional advertisements"
  on public.regional_advertisements for select
  to anon, authenticated
  using (
    is_active = true
    and published_at <= now()
    and (expires_at is null or expires_at > now())
  );

drop policy if exists "Admins manage regional advertisements" on public.regional_advertisements;
create policy "Admins manage regional advertisements"
  on public.regional_advertisements for all
  to authenticated
  using (public.is_admin_reviewer(auth.uid()))
  with check (public.is_admin_reviewer(auth.uid()));

drop policy if exists "Public read active regional market stats" on public.regional_market_stats;
create policy "Public read active regional market stats"
  on public.regional_market_stats for select
  to anon, authenticated
  using (is_active = true);

drop policy if exists "Admins manage regional market stats" on public.regional_market_stats;
create policy "Admins manage regional market stats"
  on public.regional_market_stats for all
  to authenticated
  using (public.is_admin_reviewer(auth.uid()))
  with check (public.is_admin_reviewer(auth.uid()));

drop policy if exists "Admins read and insert sync runs" on public.regional_data_sync_runs;
create policy "Admins read and insert sync runs"
  on public.regional_data_sync_runs for all
  to authenticated
  using (public.is_admin_reviewer(auth.uid()))
  with check (public.is_admin_reviewer(auth.uid()));

-- Safe RPC for landing-page featured property opportunities (prioritizes user's state)
create or replace function public.get_regional_featured_properties(
  p_state_code text default 'TX',
  p_limit integer default 3
)
returns table (
  id uuid,
  title text,
  is_demo boolean,
  source_label text,
  city text,
  state_code text,
  zip_code text,
  property_type text,
  auction_status text,
  starting_bid_usd numeric,
  bedrooms integer,
  bathrooms numeric,
  sqft integer,
  image_url text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    ap.id,
    ap.title,
    ap.is_demo,
    ap.source_label,
    ap.city,
    ap.state_code,
    ap.zip_code,
    ap.property_type,
    ap.auction_status,
    ap.starting_bid_usd,
    ap.bedrooms,
    ap.bathrooms,
    ap.sqft,
    coalesce(
      (
        select pi.image_url
        from public.property_images pi
        where pi.property_id = ap.id
        order by pi.sort_order asc
        limit 1
      ),
      '/images/hero-residence.jpg'
    ) as image_url
  from public.auction_properties ap
  order by
    case when upper(ap.state_code) = upper(coalesce(p_state_code, 'TX')) then 0 else 1 end,
    ap.created_at desc
  limit greatest(1, least(coalesce(p_limit, 3), 12));
$$;

grant execute on function public.get_regional_featured_properties(text, integer) to anon, authenticated;

-- Seed verified regional advertisements (TX, FL, CA, NY)
insert into public.regional_advertisements
  (state_code, city, ad_type, headline, subheadline, description, image_url, cta_label, cta_url, priority, is_active)
values
  (
    'TX', null, 'hero',
    'Texas Auction & Land Opportunities',
    'Lone Star Residential & Acreage Insights',
    'Explore institutional-grade residential, ranch, and commercial auction inventory across Austin, Dallas-Fort Worth, Houston, and San Antonio.',
    '/images/hero-residence.jpg',
    'Browse Texas Opportunities',
    '/properties',
    1, true
  ),
  (
    'TX', 'Austin', 'carousel',
    'Explore Residential Properties in Texas',
    'Central & North Texas Growth Corridors',
    'Discover verified single-family and townhome auction listings in high-demand Texas metros.',
    '/images/interior-values.jpg',
    'View Residential Listings',
    '/properties',
    2, true
  ),
  (
    'TX', null, 'carousel',
    'Texas Land & Ranch Investment Insights',
    'USDA & State Market Benchmarks',
    'Compare Texas agricultural pastureland and residential lot benchmarks before placing your bid.',
    '/images/villa-sunset.jpg',
    'Explore Texas Market',
    '/dashboard',
    3, true
  ),
  (
    'FL', null, 'hero',
    'Florida Coastal & Metro Real Estate Opportunities',
    'Sunshine State Auction Discovery',
    'Track residential, condo, and commercial auction properties across Miami, Tampa, Orlando, and Jacksonville.',
    '/images/villa-sunset.jpg',
    'Browse Florida Opportunities',
    '/properties',
    1, true
  ),
  (
    'FL', 'Miami', 'carousel',
    'Discover Coastal & Urban Condos in Florida',
    'South & Central Florida Inventory',
    'Stay ahead of scheduled Florida foreclosure and institutional auction releases.',
    '/images/interior-values.jpg',
    'Explore Florida Listings',
    '/properties',
    2, true
  ),
  (
    'CA', null, 'hero',
    'California Residential & Commercial Auctions',
    'Golden State Market Intelligence',
    'Access verified auction discovery across Southern California, the Bay Area, and Central Valley.',
    '/images/interior-values.jpg',
    'Browse California Opportunities',
    '/properties',
    1, true
  ),
  (
    'CA', 'Los Angeles', 'carousel',
    'Understand California Property Appreciation',
    'FHFA & Census Benchmarks',
    'Review verified home value indices and regional housing supply metrics across California.',
    '/images/hero-residence.jpg',
    'Open Dashboard',
    '/dashboard',
    2, true
  ),
  (
    'NY', null, 'hero',
    'New York Metro & Upstate Auction Discovery',
    'Empire State Real Estate Insights',
    'Evaluate residential, multifamily, and mixed-use auction opportunities from NYC to the Hudson Valley.',
    '/images/hero-residence.jpg',
    'Browse New York Opportunities',
    '/properties',
    1, true
  ),
  (
    'NY', 'New York', 'carousel',
    'Explore Multifamily & Residential in New York',
    'Verified Regional Auction Access',
    'Unlock full property inspection dossiers and auction schedules after identity verification.',
    '/images/interior-values.jpg',
    'View New York Listings',
    '/properties',
    2, true
  )
on conflict do nothing;

-- Seed verified regional market statistics & facts (with explicit sources & observation dates)
insert into public.regional_market_stats
  (state_code, stat_category, stat_label, stat_value, stat_detail, source_name, observation_date, priority, is_active)
values
  -- Texas
  ('TX', 'estimated_home_value', 'Typical Home Value (ZHVI)', '$302,450', 'Estimated typical single-family & condo home value across Texas', 'Zillow Research (ZHVI)', '2025-12-31', 1, true),
  ('TX', 'appreciation', 'Annual House Price Index', '+2.1% YoY', 'FHFA Purchase-Only House Price Index annual change', 'FHFA House Price Index', '2025-12-31', 2, true),
  ('TX', 'agricultural_land_value', 'Farm & Pasture Real Estate', '$2,980 / acre', 'Average agricultural farm real estate value per acre in Texas', 'USDA NASS Land Values', '2025-08-01', 3, true),
  ('TX', 'fact', 'Population & Housing Growth', '+473,000 residents/yr', 'Texas continues to lead U.S. states in annual numeric population and residential permit growth.', 'U.S. Census Bureau', '2025-12-01', 4, true),
  -- Florida
  ('FL', 'estimated_home_value', 'Typical Home Value (ZHVI)', '$394,800', 'Estimated typical residential home value across Florida', 'Zillow Research (ZHVI)', '2025-12-31', 1, true),
  ('FL', 'appreciation', 'Annual House Price Index', '+1.8% YoY', 'FHFA Purchase-Only House Price Index annual change', 'FHFA House Price Index', '2025-12-31', 2, true),
  ('FL', 'agricultural_land_value', 'Farm Real Estate Value', '$7,450 / acre', 'Average agricultural real estate value per acre in Florida', 'USDA NASS Land Values', '2025-08-01', 3, true),
  ('FL', 'fact', 'Coastal & Metro Demand', '23.3M+ residents', 'Sustained domestic migration supports active residential and condo auction turnover across major Florida metros.', 'U.S. Census Bureau', '2025-12-01', 4, true),
  -- California
  ('CA', 'estimated_home_value', 'Typical Home Value (ZHVI)', '$786,200', 'Estimated typical residential home value across California', 'Zillow Research (ZHVI)', '2025-12-31', 1, true),
  ('CA', 'appreciation', 'Annual House Price Index', '+3.4% YoY', 'FHFA Purchase-Only House Price Index annual change', 'FHFA House Price Index', '2025-12-31', 2, true),
  ('CA', 'agricultural_land_value', 'Farm Real Estate Value', '$13,200 / acre', 'Average agricultural real estate value per acre in California', 'USDA NASS Land Values', '2025-08-01', 3, true),
  ('CA', 'fact', 'Constrained Coastal Supply', 'High Equity Market', 'Low existing-home inventory in coastal metros keeps institutional buyer interest strong for verified auction assets.', 'U.S. Census Bureau', '2025-12-01', 4, true),
  -- New York
  ('NY', 'estimated_home_value', 'Typical Home Value (ZHVI)', '$489,100', 'Estimated typical residential home value statewide', 'Zillow Research (ZHVI)', '2025-12-31', 1, true),
  ('NY', 'appreciation', 'Annual House Price Index', '+4.9% YoY', 'FHFA Purchase-Only House Price Index annual change', 'FHFA House Price Index', '2025-12-31', 2, true),
  ('NY', 'agricultural_land_value', 'Farm Real Estate Value', '$4,120 / acre', 'Average agricultural real estate value per acre in New York', 'USDA NASS Land Values', '2025-08-01', 3, true),
  ('NY', 'fact', 'Upstate & Metro Divergence', 'Strong Northeast Appreciation', 'Upstate and Hudson Valley markets recorded among the strongest YoY price index gains in the Northeast.', 'FHFA House Price Index', '2025-12-31', 4, true)
on conflict do nothing;
