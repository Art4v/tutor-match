// ============================================================================
// Fetch Australian suburbs, towns and villages from OpenStreetMap.
// ----------------------------------------------------------------------------
// Writes lib/geo/au-places.json, the place list behind a tutor profile's
// "Suburbs covered" line (lib/geo/nearbyPlaces.js). Re-run whenever fresher
// data is wanted; the output is committed.
//
//   node scripts/fetch-osm-places.mjs           dry run: fetch and print counts
//   node scripts/fetch-osm-places.mjs --apply   fetch and write the file
//
// One Overpass query per state or territory, so every row carries its state
// without a point-in-polygon step. Only place=suburb|town|village with a name:
// hamlets, empty rural localities and informal neighbourhoods are left out.
//
// LICENCE: the output is a Derivative Database of OpenStreetMap (ODbL 1.0).
// It is published at /data/suburbs.json (app/data/suburbs.json/route.js) and
// must only ever hold place data. Never add tutor data to it, or the combined
// file would fall under share-alike too.
// ============================================================================

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APPLY = process.argv.includes("--apply");
const ENDPOINT = "https://overpass-api.de/api/interpreter";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "geo", "au-places.json");
const STATES = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"];
// A node and an area for the same place usually sit within a few km of each
// other; two genuinely different places sharing a name in one state are
// normally much further apart.
const DEDUPE_KM = 5;

function query(state) {
  return `[out:json][timeout:300];
area["ISO3166-2"="AU-${state}"]["admin_level"="4"]->.s;
nwr["place"~"^(suburb|town|village)$"]["name"](area.s);
out center tags;`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const round = (n) => Math.round(n * 1e4) / 1e4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchState(state) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "matchtutor-place-extract/1.0",
      },
      body: `data=${encodeURIComponent(query(state))}`,
    });
    if (res.ok) return (await res.json()).elements ?? [];
    console.warn(`  ${state}: HTTP ${res.status}, retrying in ${attempt * 20}s`);
    await sleep(attempt * 20_000);
  }
  throw new Error(`Overpass failed for ${state}`);
}

function toRows(state, elements) {
  const rows = [];
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    const name = el.tags?.name?.trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    rows.push([name, state, round(lat), round(lng)]);
  }
  // Dedupe: same name, same state, within DEDUPE_KM. Nodes come first in
  // Overpass output, so the point a mapper placed wins over an area centroid.
  const kept = [];
  const byName = new Map();
  for (const row of rows) {
    const seen = byName.get(row[0]) ?? [];
    if (seen.some((k) => haversineKm(k[2], k[3], row[2], row[3]) < DEDUPE_KM)) continue;
    seen.push(row);
    byName.set(row[0], seen);
    kept.push(row);
  }
  return kept;
}

const all = [];
for (const state of STATES) {
  process.stdout.write(`${state}... `);
  const rows = toRows(state, await fetchState(state));
  console.log(`${rows.length} places`);
  all.push(...rows);
  await sleep(5_000); // be polite to the shared Overpass instance
}

all.sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]) || a[2] - b[2]);
console.log(`Total: ${all.length} places`);

const doc = {
  meta: {
    source: "OpenStreetMap (place=suburb|town|village), via the Overpass API",
    licence: "ODbL-1.0",
    licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
    attribution: "© OpenStreetMap contributors",
    fetchedAt: new Date().toISOString().slice(0, 10),
    columns: ["name", "state", "lat", "lng"],
  },
  places: all,
};

if (!APPLY) {
  console.log("Dry run. Re-run with --apply to write", OUT);
} else {
  await mkdir(dirname(OUT), { recursive: true });
  // One place per line keeps diffs readable when the data is refreshed.
  const body =
    `{"meta":${JSON.stringify(doc.meta)},\n"places":[\n` +
    doc.places.map((p) => JSON.stringify(p)).join(",\n") +
    "\n]}\n";
  await writeFile(OUT, body);
  console.log("Wrote", OUT);
}
