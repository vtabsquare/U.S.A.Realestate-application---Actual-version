import type { SupabaseClient } from "@supabase/supabase-js";
import { US_STATES } from "@/lib/us-states";
import type { RegionalStatCategory } from "@/types/database";

/**
 * Official U.S. Census FIPS code -> 2-letter USPS state abbreviation mapping.
 */
const FIPS_TO_STATE_CODE: Record<string, string> = {
  "01": "AL",
  "02": "AK",
  "04": "AZ",
  "05": "AR",
  "06": "CA",
  "08": "CO",
  "09": "CT",
  "10": "DE",
  "11": "DC",
  "12": "FL",
  "13": "GA",
  "15": "HI",
  "16": "ID",
  "17": "IL",
  "18": "IN",
  "19": "IA",
  "20": "KS",
  "21": "KY",
  "22": "LA",
  "23": "ME",
  "24": "MD",
  "25": "MA",
  "26": "MI",
  "27": "MN",
  "28": "MS",
  "29": "MO",
  "30": "MT",
  "31": "NE",
  "32": "NV",
  "33": "NH",
  "34": "NJ",
  "35": "NM",
  "36": "NY",
  "37": "NC",
  "38": "ND",
  "39": "OH",
  "40": "OK",
  "41": "OR",
  "42": "PA",
  "44": "RI",
  "45": "SC",
  "46": "SD",
  "47": "TN",
  "48": "TX",
  "49": "UT",
  "50": "VT",
  "51": "VA",
  "53": "WA",
  "54": "WV",
  "55": "WI",
  "56": "WY",
};

const STATE_NAME_TO_CODE = new Map(
  US_STATES.map((s) => [s.name.toLowerCase(), s.code]),
);
const VALID_STATE_CODES = new Set(US_STATES.map((s) => s.code));

const CENSUS_ACS_URL =
  "https://api.census.gov/data/2023/acs/acs5?get=NAME,B25077_001E,B01003_001E&for=state:*";
const ZILLOW_ZHVI_STATE_URL =
  "https://files.zillowstatic.com/research/public_csvs/zhvi/State_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv";
const FHFA_HPI_MASTER_URL =
  "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv";

export interface MarketSyncResult {
  ok: boolean;
  recordsUpdated: number;
  sourceName: string;
  details: string;
}

async function fetchWithTimeout(url: string, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function upsertRegionalStat(
  adminClient: SupabaseClient,
  payload: {
    state_code: string;
    stat_category: RegionalStatCategory;
    stat_label: string;
    stat_value: string;
    stat_detail: string;
    source_name: string;
    observation_date: string;
    priority: number;
  },
): Promise<void> {
  const { data: existing } = await adminClient
    .from("regional_market_stats")
    .select("id")
    .eq("state_code", payload.state_code)
    .eq("stat_category", payload.stat_category)
    .eq("source_name", payload.source_name)
    .maybeSingle();

  const row = { ...payload, is_active: true };
  if (existing?.id) {
    await adminClient.from("regional_market_stats").update(row).eq("id", existing.id);
  } else {
    await adminClient.from("regional_market_stats").insert(row);
  }
}

async function syncCensusAcs(adminClient: SupabaseClient): Promise<{ count: number; note: string }> {
  const apiKey = (process.env["CENSUS_API_KEY"] ?? "").trim();
  const url = apiKey
    ? `${CENSUS_ACS_URL}&key=${encodeURIComponent(apiKey)}`
    : CENSUS_ACS_URL;

  const sourceName = "U.S. Census Bureau (ACS 5-Year)";
  const observationDate = "2023-12-31";
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Census API HTTP ${res.status}`);

  const contentType = res.headers.get("content-type") ?? "";
  const rawText = await res.text();
  if (!contentType.includes("json") && rawText.trimStart().startsWith("<")) {
    return {
      count: 0,
      note: apiKey
        ? "Census ACS: API returned HTML instead of JSON (verify CENSUS_API_KEY)"
        : "Census ACS: skipped (add free CENSUS_API_KEY to .env)",
    };
  }

  const rows = JSON.parse(rawText) as string[][];
  const header = rows[0] ?? [];
  const nameIdx = header.indexOf("NAME");
  const homeValIdx = header.indexOf("B25077_001E");
  const popIdx = header.indexOf("B01003_001E");
  const stateIdx = header.indexOf("state");

  let count = 0;
  for (const row of rows.slice(1)) {
    const fips = row[stateIdx];
    const stateCode = fips ? FIPS_TO_STATE_CODE[fips] : undefined;
    if (!stateCode) continue;

    const stateName = row[nameIdx] || stateCode;
    const medianHomeVal = Number(row[homeValIdx]);
    const population = Number(row[popIdx]);

    if (Number.isFinite(medianHomeVal) && medianHomeVal > 0) {
      await upsertRegionalStat(adminClient, {
        state_code: stateCode,
        stat_category: "estimated_home_value",
        stat_label: "Median Home Value (ACS)",
        stat_value: `$${medianHomeVal.toLocaleString("en-US")}`,
        stat_detail: `Census-estimated median owner-occupied home value in ${stateName}`,
        source_name: sourceName,
        observation_date: observationDate,
        priority: 2,
      });
      count += 1;
    }

    if (Number.isFinite(population) && population > 0) {
      await upsertRegionalStat(adminClient, {
        state_code: stateCode,
        stat_category: "fact",
        stat_label: "State Population Benchmark",
        stat_value: `${(population / 1_000_000).toFixed(2)}M residents`,
        stat_detail: `Official U.S. Census ACS 5-Year population estimate for ${stateName}.`,
        source_name: sourceName,
        observation_date: observationDate,
        priority: 6,
      });
      count += 1;
    }
  }
  return { count, note: `Census ACS: ${count} updated` };
}

async function syncZillowZhvi(adminClient: SupabaseClient): Promise<number> {
  const sourceName = "Zillow Research (ZHVI)";
  const res = await fetchWithTimeout(ZILLOW_ZHVI_STATE_URL, 20000);
  if (!res.ok) throw new Error(`Zillow ZHVI CSV HTTP ${res.status}`);

  const text = await res.text();
  const lines = text.trim().split(/\r?\n/);
  const header = (lines[0] ?? "").split(",");
  const regionNameIdx = header.indexOf("RegionName");
  const stateNameIdx = header.indexOf("StateName");
  const latestColIdx = header.length - 1;
  const latestDate = header[latestColIdx] ?? "";

  if (regionNameIdx < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(latestDate)) {
    throw new Error("Unexpected Zillow ZHVI CSV header format.");
  }

  let count = 0;
  for (const line of lines.slice(1)) {
    const cols = line.split(",");
    const rawStateCode = (cols[stateNameIdx] ?? "").trim().toUpperCase();
    const regionName = (cols[regionNameIdx] ?? "").trim();
    const stateCode = VALID_STATE_CODES.has(rawStateCode)
      ? rawStateCode
      : STATE_NAME_TO_CODE.get(regionName.toLowerCase());
    if (!stateCode) continue;

    const latestVal = Number(cols[latestColIdx]);
    if (!Number.isFinite(latestVal) || latestVal <= 0) continue;

    await upsertRegionalStat(adminClient, {
      state_code: stateCode,
      stat_category: "estimated_home_value",
      stat_label: "Typical Home Value (ZHVI)",
      stat_value: `$${Math.round(latestVal).toLocaleString("en-US")}`,
      stat_detail: `Zillow Home Value Index typical single-family & condo value in ${regionName || stateCode}`,
      source_name: sourceName,
      observation_date: latestDate,
      priority: 1,
    });
    count += 1;
  }
  return count;
}

function quarterEndDate(yr: number, qtr: number): string {
  const monthEnd: Record<number, string> = {
    1: "03-31",
    2: "06-30",
    3: "09-30",
    4: "12-31",
  };
  return `${yr}-${monthEnd[qtr] ?? "12-31"}`;
}

async function syncFhfaHpi(adminClient: SupabaseClient): Promise<number> {
  const sourceName = "FHFA House Price Index";
  const res = await fetchWithTimeout(FHFA_HPI_MASTER_URL, 25000);
  if (!res.ok) throw new Error(`FHFA HPI CSV HTTP ${res.status}`);

  const text = await res.text();
  const lines = text.trim().split(/\r?\n/);
  const header = (lines[0] ?? "").split(",");
  const idxType = header.indexOf("hpi_type");
  const idxFlavor = header.indexOf("hpi_flavor");
  const idxFreq = header.indexOf("frequency");
  const idxLevel = header.indexOf("level");
  const idxPlace = header.indexOf("place_id");
  const idxYr = header.indexOf("yr");
  const idxPeriod = header.indexOf("period");
  const idxVal = header.indexOf("index_sa");

  // Map<stateCode, Map<"YYYY-Q", number>>
  const byState = new Map<string, Map<string, number>>();
  const latestByState = new Map<string, { yr: number; period: number; val: number }>();

  for (const line of lines.slice(1)) {
    const cols = line.split(",");
    if (
      cols[idxType] !== "traditional" ||
      cols[idxFlavor] !== "purchase-only" ||
      cols[idxFreq] !== "quarterly" ||
      cols[idxLevel] !== "State"
    ) {
      continue;
    }

    const stateCode = (cols[idxPlace] ?? "").trim().toUpperCase();
    if (!VALID_STATE_CODES.has(stateCode)) continue;

    const yr = Number(cols[idxYr]);
    const period = Number(cols[idxPeriod]);
    const val = Number(cols[idxVal]);
    if (!Number.isFinite(yr) || !Number.isFinite(period) || !Number.isFinite(val)) continue;

    let stateMap = byState.get(stateCode);
    if (!stateMap) {
      stateMap = new Map();
      byState.set(stateCode, stateMap);
    }
    stateMap.set(`${yr}-${period}`, val);

    const prevLatest = latestByState.get(stateCode);
    if (!prevLatest || yr > prevLatest.yr || (yr === prevLatest.yr && period > prevLatest.period)) {
      latestByState.set(stateCode, { yr, period, val });
    }
  }

  let count = 0;
  for (const [stateCode, latest] of latestByState.entries()) {
    const prevYrVal = byState.get(stateCode)?.get(`${latest.yr - 1}-${latest.period}`);
    if (!prevYrVal || prevYrVal <= 0) continue;

    const yoy = ((latest.val - prevYrVal) / prevYrVal) * 100;
    const sign = yoy >= 0 ? "+" : "";
    await upsertRegionalStat(adminClient, {
      state_code: stateCode,
      stat_category: "appreciation",
      stat_label: "Annual House Price Index",
      stat_value: `${sign}${yoy.toFixed(1)}% YoY`,
      stat_detail: `FHFA Purchase-Only House Price Index YoY change (Q${latest.period} ${latest.yr})`,
      source_name: sourceName,
      observation_date: quarterEndDate(latest.yr, latest.period),
      priority: 2,
    });
    count += 1;
  }
  return count;
}

async function syncUsdaLandValues(adminClient: SupabaseClient): Promise<number> {
  const apiKey = (process.env["USDA_NASS_API_KEY"] ?? "").trim();
  if (!apiKey) return 0;

  const sourceName = "USDA NASS Land Values";
  const url = `https://quickstats.nass.usda.gov/api/api_GET/?key=${encodeURIComponent(
    apiKey,
  )}&commodity_desc=AG%20LAND&statisticcat_desc=ASSET%20VALUE&unit_desc=%24%20%2F%20ACRE&agg_level_desc=STATE&year__GE=2023&format=JSON`;
  const res = await fetchWithTimeout(url, 15000);
  if (!res.ok) throw new Error(`USDA NASS API HTTP ${res.status}`);

  const json = (await res.json()) as {
    data?: Array<{ state_alpha?: string; year?: string; Value?: string }>;
  };
  const latestByState = new Map<string, { year: number; value: number }>();
  for (const row of json.data ?? []) {
    const code = (row.state_alpha ?? "").trim().toUpperCase();
    const yr = Number(row.year);
    const val = Number((row.Value ?? "").replace(/,/g, ""));
    if (!VALID_STATE_CODES.has(code) || !Number.isFinite(yr) || !Number.isFinite(val)) continue;
    const prev = latestByState.get(code);
    if (!prev || yr > prev.year) latestByState.set(code, { year: yr, value: val });
  }

  let count = 0;
  for (const [stateCode, entry] of latestByState.entries()) {
    await upsertRegionalStat(adminClient, {
      state_code: stateCode,
      stat_category: "agricultural_land_value",
      stat_label: "Farm Real Estate Value",
      stat_value: `$${Math.round(entry.value).toLocaleString("en-US")} / acre`,
      stat_detail: `Average agricultural farm real estate value per acre (${entry.year})`,
      source_name: sourceName,
      observation_date: `${entry.year}-08-01`,
      priority: 3,
    });
    count += 1;
  }
  return count;
}

/**
 * Checks whether today's daily 9:00 AM scheduled regional market data sync is due.
 * Returns true if current local time is >= 09:00 today and no successful/partial
 * sync has completed since today's 09:00 (or if no sync has ever run).
 */
export async function isRegionalSyncDue(adminClient: SupabaseClient): Promise<boolean> {
  const now = new Date();
  const todayNineAm = new Date(now);
  todayNineAm.setHours(9, 0, 0, 0);

  // If it's before 9:00 AM today, check against yesterday's 9:00 AM window.
  const latestScheduledWindow =
    now >= todayNineAm
      ? todayNineAm
      : new Date(todayNineAm.getTime() - 24 * 60 * 60 * 1000);

  const { data } = await adminClient
    .from("regional_data_sync_runs")
    .select("completed_at, status")
    .in("status", ["success", "partial"])
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data?.completed_at) return true;
  return new Date(data.completed_at as string) < latestScheduledWindow;
}

let inFlightSync: Promise<MarketSyncResult> | null = null;

/**
 * Daily scheduler runner: fetches verified state-level data from Zillow Research (ZHVI),
 * FHFA House Price Index, U.S. Census Bureau (ACS), and USDA NASS (when key is set).
 * Deduplicates concurrent calls so multiple page loads never trigger parallel syncs.
 */
export async function runRegionalMarketSync(
  adminClient: SupabaseClient,
  triggerType: "scheduled" | "manual",
): Promise<MarketSyncResult> {
  if (inFlightSync) {
    return inFlightSync;
  }

  inFlightSync = (async () => {
    const startedAt = new Date().toISOString();
    const sourcesLabel = "Zillow ZHVI, FHFA HPI, U.S. Census ACS, USDA NASS";

    const results = await Promise.allSettled([
      syncZillowZhvi(adminClient),
      syncFhfaHpi(adminClient),
      syncCensusAcs(adminClient),
      syncUsdaLandValues(adminClient),
    ]);

    const names = ["Zillow ZHVI", "FHFA HPI", "Census ACS", "USDA NASS"];
    let recordsUpdated = 0;
    const notes: string[] = [];
    let failures = 0;

    results.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        if (typeof res.value === "number") {
          recordsUpdated += res.value;
          notes.push(
            idx === 3 && res.value === 0
              ? "USDA NASS: skipped (add USDA_NASS_API_KEY to .env)"
              : `${names[idx]}: ${res.value} updated`,
          );
        } else {
          recordsUpdated += res.value.count;
          notes.push(res.value.note);
        }
      } else {
        failures += 1;
        notes.push(`${names[idx]}: failed (${res.reason instanceof Error ? res.reason.message : "error"})`);
      }
    });

    const status: "success" | "partial" | "failed" =
      failures === 0 ? "success" : recordsUpdated > 0 ? "partial" : "failed";
    const details = notes.join(" · ");

    await adminClient.from("regional_data_sync_runs").insert({
      trigger_type: triggerType,
      source_name: sourcesLabel,
      status,
      records_updated: recordsUpdated,
      details,
      started_at: startedAt,
      completed_at: new Date().toISOString(),
    });

    return {
      ok: status !== "failed",
      recordsUpdated,
      sourceName: sourcesLabel,
      details,
    };
  })().finally(() => {
    inFlightSync = null;
  });

  return inFlightSync;
}
