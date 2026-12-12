// ============================================================================
// Places within a radius: the pure half of a profile's "Suburbs covered" line.
// ----------------------------------------------------------------------------
// Takes the place rows as an argument rather than importing the data file, so
// plain Node can test it (tests/nearbyPlaces.test.mjs) and the data stays out
// of anything that does not ask for it. The data-bound wrapper is
// lib/geo/coveredSuburbs.js.
//
// Relative imports only (no `@/`), for the same reason.
// ============================================================================

import { haversineKm } from "../cities.js";

// Same Earth radius as haversineKm (6371 km), so the box can never be tighter
// than the circle; the 1% slack absorbs floating-point noise at the edge.
const KM_PER_DEG_LAT = (6371 * Math.PI) / 180;
const SLACK = 1.01;

/**
 * Every place within `radiusKm` of (lat, lng), nearest first.
 * `places` rows are `[name, state, lat, lng]` (lib/geo/au-places.json).
 * Returns `[{ name, state, km }]`, one entry per name: when two places with
 * the same name are both in range (rare: a node and an area that survived the
 * extract's dedupe), only the nearer one is kept.
 */
export function placesWithin(places, lat, lng, radiusKm) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !(radiusKm > 0)) return [];

  // Cheap bounding box first, so the trig only runs on candidates.
  const dLat = (radiusKm / KM_PER_DEG_LAT) * SLACK;
  const dLng = (radiusKm * SLACK) / (KM_PER_DEG_LAT * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));

  const hits = [];
  for (const [name, state, pLat, pLng] of places) {
    if (Math.abs(pLat - lat) > dLat || Math.abs(pLng - lng) > dLng) continue;
    const km = haversineKm(lat, lng, pLat, pLng);
    if (km <= radiusKm) hits.push({ name, state, km });
  }
  hits.sort((a, b) => a.km - b.km || a.name.localeCompare(b.name));

  const seen = new Set();
  return hits.filter((h) => (seen.has(h.name) ? false : (seen.add(h.name), true)));
}
