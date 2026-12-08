export const US_STATES: ReadonlyArray<{ code: string; name: string; lat: number; lng: number }> = [
  { code: "AL", name: "Alabama", lat: 32.3777, lng: -86.3006 },
  { code: "AK", name: "Alaska", lat: 58.3019, lng: -134.4197 },
  { code: "AZ", name: "Arizona", lat: 33.4484, lng: -112.074 },
  { code: "AR", name: "Arkansas", lat: 34.7465, lng: -92.2896 },
  { code: "CA", name: "California", lat: 38.5816, lng: -121.4944 },
  { code: "CO", name: "Colorado", lat: 39.7392, lng: -104.9903 },
  { code: "CT", name: "Connecticut", lat: 41.7658, lng: -72.6734 },
  { code: "DE", name: "Delaware", lat: 39.1582, lng: -75.5244 },
  { code: "FL", name: "Florida", lat: 30.4383, lng: -84.2807 },
  { code: "GA", name: "Georgia", lat: 33.749, lng: -84.388 },
  { code: "HI", name: "Hawaii", lat: 21.3069, lng: -157.8583 },
  { code: "ID", name: "Idaho", lat: 43.615, lng: -116.2023 },
  { code: "IL", name: "Illinois", lat: 39.7817, lng: -89.6501 },
  { code: "IN", name: "Indiana", lat: 39.7684, lng: -86.1581 },
  { code: "IA", name: "Iowa", lat: 41.5868, lng: -93.625 },
  { code: "KS", name: "Kansas", lat: 39.0473, lng: -95.6752 },
  { code: "KY", name: "Kentucky", lat: 38.2009, lng: -84.8733 },
  { code: "LA", name: "Louisiana", lat: 30.4515, lng: -91.1871 },
  { code: "ME", name: "Maine", lat: 44.3106, lng: -69.7795 },
  { code: "MD", name: "Maryland", lat: 38.9784, lng: -76.4922 },
  { code: "MA", name: "Massachusetts", lat: 42.3601, lng: -71.0589 },
  { code: "MI", name: "Michigan", lat: 42.7325, lng: -84.5555 },
  { code: "MN", name: "Minnesota", lat: 44.9537, lng: -93.09 },
  { code: "MS", name: "Mississippi", lat: 32.2988, lng: -90.1848 },
  { code: "MO", name: "Missouri", lat: 38.5767, lng: -92.1735 },
  { code: "MT", name: "Montana", lat: 46.5891, lng: -112.0391 },
  { code: "NE", name: "Nebraska", lat: 40.8136, lng: -96.7026 },
  { code: "NV", name: "Nevada", lat: 39.1638, lng: -119.7674 },
  { code: "NH", name: "New Hampshire", lat: 43.2081, lng: -71.5376 },
  { code: "NJ", name: "New Jersey", lat: 40.2206, lng: -74.7597 },
  { code: "NM", name: "New Mexico", lat: 35.687, lng: -105.9378 },
  { code: "NY", name: "New York", lat: 42.6526, lng: -73.7562 },
  { code: "NC", name: "North Carolina", lat: 35.7796, lng: -78.6382 },
  { code: "ND", name: "North Dakota", lat: 46.8083, lng: -100.7837 },
  { code: "OH", name: "Ohio", lat: 39.9612, lng: -82.9988 },
  { code: "OK", name: "Oklahoma", lat: 35.4676, lng: -97.5164 },
  { code: "OR", name: "Oregon", lat: 44.9429, lng: -123.0351 },
  { code: "PA", name: "Pennsylvania", lat: 40.2732, lng: -76.8867 },
  { code: "RI", name: "Rhode Island", lat: 41.824, lng: -71.4128 },
  { code: "SC", name: "South Carolina", lat: 34.0007, lng: -81.0348 },
  { code: "SD", name: "South Dakota", lat: 44.3668, lng: -100.3538 },
  { code: "TN", name: "Tennessee", lat: 36.1627, lng: -86.7816 },
  { code: "TX", name: "Texas", lat: 30.2672, lng: -97.7431 },
  { code: "UT", name: "Utah", lat: 40.7608, lng: -111.891 },
  { code: "VT", name: "Vermont", lat: 44.2601, lng: -72.5754 },
  { code: "VA", name: "Virginia", lat: 37.5407, lng: -77.436 },
  { code: "WA", name: "Washington", lat: 47.0379, lng: -122.9007 },
  { code: "WV", name: "West Virginia", lat: 38.3498, lng: -81.6326 },
  { code: "WI", name: "Wisconsin", lat: 43.0731, lng: -89.4012 },
  { code: "WY", name: "Wyoming", lat: 41.14, lng: -104.8202 },
  { code: "DC", name: "District of Columbia", lat: 38.9072, lng: -77.0369 },
];

interface CityCentroid {
  city: string;
  stateCode: string;
  zipPrefix: string;
  lat: number;
  lng: number;
}

const MAJOR_CITY_CENTROIDS: ReadonlyArray<CityCentroid> = [
  { city: "Austin", stateCode: "TX", zipPrefix: "787", lat: 30.2672, lng: -97.7431 },
  { city: "Dallas", stateCode: "TX", zipPrefix: "752", lat: 32.7767, lng: -96.797 },
  { city: "Houston", stateCode: "TX", zipPrefix: "770", lat: 29.7604, lng: -95.3698 },
  { city: "Phoenix", stateCode: "AZ", zipPrefix: "850", lat: 33.4484, lng: -112.074 },
  { city: "Tucson", stateCode: "AZ", zipPrefix: "857", lat: 32.2226, lng: -110.9747 },
  { city: "Tampa", stateCode: "FL", zipPrefix: "336", lat: 27.9506, lng: -82.4572 },
  { city: "Orlando", stateCode: "FL", zipPrefix: "328", lat: 28.5383, lng: -81.3792 },
  { city: "Miami", stateCode: "FL", zipPrefix: "331", lat: 25.7617, lng: -80.1918 },
  { city: "Jacksonville", stateCode: "FL", zipPrefix: "322", lat: 30.3322, lng: -81.6557 },
  { city: "Atlanta", stateCode: "GA", zipPrefix: "303", lat: 33.749, lng: -84.388 },
  { city: "Charlotte", stateCode: "NC", zipPrefix: "282", lat: 35.2271, lng: -80.8431 },
  { city: "Raleigh", stateCode: "NC", zipPrefix: "276", lat: 35.7796, lng: -78.6382 },
  { city: "Nashville", stateCode: "TN", zipPrefix: "372", lat: 36.1627, lng: -86.7816 },
  { city: "Chicago", stateCode: "IL", zipPrefix: "606", lat: 41.8781, lng: -87.6298 },
  { city: "Columbus", stateCode: "OH", zipPrefix: "432", lat: 39.9612, lng: -82.9988 },
  { city: "Cleveland", stateCode: "OH", zipPrefix: "441", lat: 41.4993, lng: -81.6944 },
  { city: "Denver", stateCode: "CO", zipPrefix: "802", lat: 39.7392, lng: -104.9903 },
  { city: "Las Vegas", stateCode: "NV", zipPrefix: "891", lat: 36.1699, lng: -115.1398 },
  { city: "Los Angeles", stateCode: "CA", zipPrefix: "900", lat: 34.0522, lng: -118.2437 },
  { city: "San Diego", stateCode: "CA", zipPrefix: "921", lat: 32.7157, lng: -117.1611 },
  { city: "Sacramento", stateCode: "CA", zipPrefix: "958", lat: 38.5816, lng: -121.4944 },
  { city: "Seattle", stateCode: "WA", zipPrefix: "981", lat: 47.6062, lng: -122.3321 },
  { city: "New York", stateCode: "NY", zipPrefix: "100", lat: 40.7128, lng: -74.006 },
  { city: "Philadelphia", stateCode: "PA", zipPrefix: "191", lat: 39.9526, lng: -75.1652 },
  { city: "Detroit", stateCode: "MI", zipPrefix: "482", lat: 42.3314, lng: -83.0458 },
];

export interface ResolvedLocationResult {
  label: string;
  latitude: number | null;
  longitude: number | null;
  precision: "geocoder" | "city_centroid" | "state_centroid" | "none";
}

export function resolveApproximateUsLocation(
  stateCode: string,
  city: string,
  zipCode?: string,
): ResolvedLocationResult {
  const cleanCity = city.trim();
  const cleanZip = zipCode?.trim() ?? "";
  const label = cleanZip
    ? `${cleanCity}, ${stateCode} ${cleanZip}`
    : `${cleanCity}, ${stateCode}`;

  const matchedCity = MAJOR_CITY_CENTROIDS.find(
    (entry) =>
      entry.stateCode === stateCode &&
      (entry.city.toLowerCase() === cleanCity.toLowerCase() ||
        (cleanZip.length >= 3 && cleanZip.startsWith(entry.zipPrefix))),
  );

  if (matchedCity) {
    return {
      label,
      latitude: matchedCity.lat,
      longitude: matchedCity.lng,
      precision: "city_centroid",
    };
  }

  const matchedState = US_STATES.find((s) => s.code === stateCode);
  if (matchedState) {
    return {
      label,
      latitude: matchedState.lat,
      longitude: matchedState.lng,
      precision: "state_centroid",
    };
  }

  return {
    label,
    latitude: null,
    longitude: null,
    precision: "none",
  };
}
