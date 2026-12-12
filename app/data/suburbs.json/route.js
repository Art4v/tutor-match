import { placeDataFile } from "@/lib/geo/coveredSuburbs";

// /data/suburbs.json: the public copy of lib/geo/au-places.json.
// That file is derived from OpenStreetMap, which licenses it under ODbL 1.0,
// and because tutor profiles use it publicly the licence asks that the
// derived database itself be available. This route is that availability.
// The file holds place data only (name, state, lat, lng), never tutor data.
// Static: built once per deploy, outside the middleware matcher.
export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(placeDataFile()), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
