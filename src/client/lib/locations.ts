export interface CuratedPlace {
  name: string;
  region: string;
  displayArea: string;
  lat: number;
  lng: number;
}

export interface PlaceSuggestion {
  displayArea: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'curated' | 'geocoder';
}

export const LOCATION_LABEL_PRESETS = ['Home', 'Work', 'Studio', 'Campus'] as const;

export const CURATED_PLACES: CuratedPlace[] = [
  { name: 'Mission District', region: 'San Francisco, CA', displayArea: 'Mission District, SF', lat: 37.7599, lng: -122.4148 },
  { name: 'SoMa', region: 'San Francisco, CA', displayArea: 'SoMa, SF', lat: 37.7785, lng: -122.4056 },
  { name: 'San Francisco', region: 'California, US', displayArea: 'San Francisco, CA', lat: 37.7749, lng: -122.4194 },
  { name: 'Oakland', region: 'East Bay, CA', displayArea: 'Oakland, CA', lat: 37.8044, lng: -122.2712 },
  { name: 'Berkeley', region: 'East Bay, CA', displayArea: 'Berkeley, CA', lat: 37.8715, lng: -122.273 },
  { name: 'Brooklyn', region: 'New York, NY', displayArea: 'Brooklyn, NY', lat: 40.6782, lng: -73.9442 },
  { name: 'Manhattan', region: 'New York, NY', displayArea: 'Manhattan, NY', lat: 40.7831, lng: -73.9712 },
  { name: 'New York', region: 'New York, US', displayArea: 'New York, NY', lat: 40.7128, lng: -74.006 },
  { name: 'Los Angeles', region: 'California, US', displayArea: 'Los Angeles, CA', lat: 34.0522, lng: -118.2437 },
  { name: 'Seattle', region: 'Washington, US', displayArea: 'Seattle, WA', lat: 47.6062, lng: -122.3321 },
  { name: 'Portland', region: 'Oregon, US', displayArea: 'Portland, OR', lat: 45.5152, lng: -122.6784 },
  { name: 'Austin', region: 'Texas, US', displayArea: 'Austin, TX', lat: 30.2672, lng: -97.7431 },
  { name: 'Chicago', region: 'Illinois, US', displayArea: 'Chicago, IL', lat: 41.8781, lng: -87.6298 },
  { name: 'Denver', region: 'Colorado, US', displayArea: 'Denver, CO', lat: 39.7392, lng: -104.9903 },
  { name: 'Boston', region: 'Massachusetts, US', displayArea: 'Boston, MA', lat: 42.3601, lng: -71.0589 },
  { name: 'Miami', region: 'Florida, US', displayArea: 'Miami, FL', lat: 25.7617, lng: -80.1918 },
  { name: 'Toronto', region: 'Ontario, Canada', displayArea: 'Toronto, ON', lat: 43.6532, lng: -79.3832 },
  { name: 'Vancouver', region: 'British Columbia, Canada', displayArea: 'Vancouver, BC', lat: 49.2827, lng: -123.1207 },
  { name: 'London', region: 'United Kingdom', displayArea: 'London, UK', lat: 51.5072, lng: -0.1276 },
  { name: 'Berlin', region: 'Germany', displayArea: 'Berlin, DE', lat: 52.52, lng: 13.405 },
  { name: 'Paris', region: 'France', displayArea: 'Paris, FR', lat: 48.8566, lng: 2.3522 },
  { name: 'Amsterdam', region: 'Netherlands', displayArea: 'Amsterdam, NL', lat: 52.3676, lng: 4.9041 },
  { name: 'Dublin', region: 'Ireland', displayArea: 'Dublin, IE', lat: 53.3498, lng: -6.2603 },
  { name: 'Tokyo', region: 'Japan', displayArea: 'Tokyo, JP', lat: 35.6762, lng: 139.6503 },
  { name: 'Seoul', region: 'South Korea', displayArea: 'Seoul, KR', lat: 37.5665, lng: 126.978 },
  { name: 'Singapore', region: 'Singapore', displayArea: 'Singapore', lat: 1.3521, lng: 103.8198 },
  { name: 'Sydney', region: 'NSW, Australia', displayArea: 'Sydney, AU', lat: -33.8688, lng: 151.2093 },
  { name: 'Melbourne', region: 'VIC, Australia', displayArea: 'Melbourne, AU', lat: -37.8136, lng: 144.9631 },
  { name: 'Auckland', region: 'New Zealand', displayArea: 'Auckland, NZ', lat: -36.8485, lng: 174.7633 },
  { name: 'Wellington', region: 'New Zealand', displayArea: 'Wellington, NZ', lat: -41.2865, lng: 174.7762 },
  { name: 'Christchurch', region: 'New Zealand', displayArea: 'Christchurch, NZ', lat: -43.5321, lng: 172.6362 },
  { name: 'Bengaluru', region: 'Karnataka, India', displayArea: 'Bengaluru, IN', lat: 12.9716, lng: 77.5946 },
  { name: 'Mumbai', region: 'Maharashtra, India', displayArea: 'Mumbai, IN', lat: 19.076, lng: 72.8777 },
  { name: 'São Paulo', region: 'Brazil', displayArea: 'São Paulo, BR', lat: -23.5505, lng: -46.6333 },
  { name: 'Mexico City', region: 'Mexico', displayArea: 'Mexico City, MX', lat: 19.4326, lng: -99.1332 },
  { name: 'Cape Town', region: 'South Africa', displayArea: 'Cape Town, ZA', lat: -33.9249, lng: 18.4241 },
];

export function roundCoord(val: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export function roundPrivacyCoords(
  lat: number,
  lng: number,
  decimals = 2
): { lat: number; lng: number } {
  return {
    lat: roundCoord(lat, decimals),
    lng: roundCoord(lng, decimals),
  };
}

export function formatApproxCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lng).toFixed(2)}°${lngDir}`;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function searchCuratedPlaces(query: string, limit = 6): PlaceSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ place: CuratedPlace; score: number }> = [];

  for (const place of CURATED_PLACES) {
    const haystack = `${place.name} ${place.displayArea} ${place.region}`.toLowerCase();
    if (!tokens.every((tok) => haystack.includes(tok))) continue;
    let score = 1;
    if (place.name.toLowerCase().startsWith(q)) score += 3;
    else if (place.displayArea.toLowerCase().startsWith(q)) score += 2;
    scored.push({ place, score });
  }

  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return scored.slice(0, limit).map(({ place }) => ({
    displayArea: place.displayArea,
    subtitle: place.region,
    lat: place.lat,
    lng: place.lng,
    source: 'curated',
  }));
}

export function findNearestCuratedPlace(lat: number, lng: number, maxDeg = 0.6): CuratedPlace | null {
  let best: CuratedPlace | null = null;
  let bestDistSq = maxDeg * maxDeg;
  for (const place of CURATED_PLACES) {
    const dLat = place.lat - lat;
    const dLng = place.lng - lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq <= bestDistSq) {
      bestDistSq = distSq;
      best = place;
    }
  }
  return best;
}

/**
 * Parses common coordinate formats pasted by users:
 * - "37.7749, -122.4194" or "37.7749 -122.4194" or "(37.7749, -122.4194)"
 * - "37.7749° N, 122.4194° W"
 * - Google Maps URLs ("@37.7749,-122.4194", "?q=37.7749,-122.4194", "!3d37.7749!4d-122.4194")
 * - OpenStreetMap URLs ("#map=13/37.7749/-122.4194")
 */
export function parseCoordinateInput(raw: string): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;

  const google3d4d = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i);
  if (google3d4d) {
    const lat = Number(google3d4d[1]);
    const lng = Number(google3d4d[2]);
    if (isValidLatLng(lat, lng)) return { lat: roundCoord(lat), lng: roundCoord(lng) };
  }

  const osmHash = text.match(/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/i);
  if (osmHash) {
    const lat = Number(osmHash[1]);
    const lng = Number(osmHash[2]);
    if (isValidLatLng(lat, lng)) return { lat: roundCoord(lat), lng: roundCoord(lng) };
  }

  const urlAtOrQuery = text.match(/(?:@|[?&](?:q|ll|query)=)(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i);
  if (urlAtOrQuery) {
    const lat = Number(urlAtOrQuery[1]);
    const lng = Number(urlAtOrQuery[2]);
    if (isValidLatLng(lat, lng)) return { lat: roundCoord(lat), lng: roundCoord(lng) };
  }

  const cardinal = text.match(
    /^\(?\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s;]+\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?$/i
  );
  if (cardinal) {
    let lat = Number(cardinal[1]);
    let lng = Number(cardinal[3]);
    const latHemi = cardinal[2]?.toUpperCase();
    const lngHemi = cardinal[4]?.toUpperCase();
    if (latHemi === 'S') lat = -Math.abs(lat);
    else if (latHemi === 'N') lat = Math.abs(lat);
    if (lngHemi === 'W') lng = -Math.abs(lng);
    else if (lngHemi === 'E') lng = Math.abs(lng);

    if (isValidLatLng(lat, lng)) {
      return { lat: roundCoord(lat), lng: roundCoord(lng) };
    }
  }

  return null;
}

export function mergePlaceSuggestions(
  curated: PlaceSuggestion[],
  remote: PlaceSuggestion[],
  limit = 6
): PlaceSuggestion[] {
  const merged: PlaceSuggestion[] = [];
  for (const item of [...remote, ...curated]) {
    const duplicate = merged.some(
      (existing) =>
        Math.abs(existing.lat - item.lat) < 0.05 && Math.abs(existing.lng - item.lng) < 0.05
    );
    if (!duplicate) {
      merged.push(item);
    }
    if (merged.length >= limit) break;
  }
  return merged;
}
