// ============================================================================
// The suburbs a tutor's in-person radius covers, for /tutor/[slug].
// ----------------------------------------------------------------------------
// SERVER ONLY. It imports lib/geo/au-places.json (~7k OpenStreetMap places),
// so importing it from a client component would ship the whole file to every
// browser. Call it in a server component and pass the result down as a prop.
//
// The list is written onto the profile as visible text because search engines
// match words on the page: they cannot read the map or work out a radius, so
// without it a Westmead tutor never matches a "Parramatta" search. JSON-LD
// `areaServed` carries the same list, since structured data should mirror
// what the page shows.
// ============================================================================

import placeData from "./au-places.json";
import { placesWithin } from "./nearbyPlaces.js";

export const PLACES_ATTRIBUTION = placeData.meta.attribution;

/**
 * `[{ name, state, km }]` nearest first, or `[]` when the tutor does not teach
 * in person or has no saved coordinates (online-only and location-less
 * profiles show nothing new). `tutor` is the display shape
 * (tutorRowToDetail / editorToDisplay).
 */
export function coveredSuburbs(tutor) {
  if (!tutor?.deliversInPerson) return [];
  const sa = tutor.serviceArea;
  const lat = Number(sa?.lat);
  const lng = Number(sa?.lng);
  const radiusKm = Number(sa?.radiusKm ?? 10);
  return placesWithin(placeData.places, lat, lng, radiusKm);
}

/** The whole data file, for the public ODbL copy at /data/suburbs.json. */
export function placeDataFile() {
  return placeData;
}
