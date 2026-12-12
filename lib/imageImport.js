// ============================================================================
// Import a profile photo from a URL (SERVER-ONLY).
// ----------------------------------------------------------------------------
// Used by /api/admin/managed-tutors/import-avatar, so an admin setting up a
// managed tutor can bring their photo over from a HighSchoolTutors listing (or
// a direct image link) instead of downloading and re-uploading it by hand.
//
// The server fetches a URL an admin typed, so this file is mostly SSRF
// defence, every layer of it required:
//   * https only, default port, no credentials in the URL;
//   * the host must be in IMPORT_ALLOWED_HOSTS (exact match);
//   * the address the socket actually connects to is checked (a custom
//     `lookup` on node:https), so a DNS answer pointing at a private, loopback
//     or link-local address is refused, and DNS rebinding between a check and
//     the connect cannot slip past it;
//   * redirects are followed by hand, at most MAX_REDIRECTS, and every hop is
//     re-checked against all of the above;
//   * one deadline (TIMEOUT_MS) covers every hop, and a body past its byte
//     limit aborts the download.
// The image is then checked by its magic bytes (JPEG, PNG or WebP, never SVG)
// and re-encoded with sharp, which strips every byte of metadata.
//
// Plain ESM with no "@/" imports, so `node --test` can load it directly
// (tests/imageImport.test.mjs).
// ============================================================================

import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import sharp from "sharp";

/**
 * Hosts an import may fetch from, on every hop. Exact hostnames, lowercase.
 * To add a source, add its host here (and, if it has listing pages, teach
 * resolveImportSource about them).
 */
export const IMPORT_ALLOWED_HOSTS = Object.freeze([
  "highschooltutors.com.au",
  "highschooltutors.s3.ap-southeast-2.amazonaws.com",
]);

const HST_SITE = "highschooltutors.com.au";
const HST_PHOTOS_HOST = "highschooltutors.s3.ap-southeast-2.amazonaws.com";

export const MAX_REDIRECTS = 3;
export const TIMEOUT_MS = 10_000;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
export const MAX_URL_LENGTH = 2048;
export const AVATAR_PX = 512;

/** An error whose message is written to be shown in the editor. */
export class ImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ImportError";
    this.status = status;
  }
}

// --- URL checks --------------------------------------------------------------

/**
 * Parse and check one URL against the scheme, port, credential and host
 * rules. Returns the URL object or throws ImportError. Used on the admin's
 * input and again on every redirect hop.
 */
export function checkUrl(input) {
  if (typeof input !== "string" || !input.trim()) throw new ImportError("Enter a URL.");
  if (input.length > MAX_URL_LENGTH) throw new ImportError("That URL is too long.");
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new ImportError("That is not a valid URL.");
  }
  if (url.protocol !== "https:") throw new ImportError("Only https links can be imported.");
  if (url.username || url.password) throw new ImportError("Host not allowed.");
  if (url.port && url.port !== "443") throw new ImportError("Host not allowed.");
  if (!isAllowedHost(url.hostname)) throw new ImportError("Host not allowed.");
  return url;
}

export function isAllowedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  return IMPORT_ALLOWED_HOSTS.includes(host);
}

/** A HighSchoolTutors listing page: /listings/<number>. */
export function isListingUrl(url) {
  return url.hostname.toLowerCase() === HST_SITE && /^\/listings\/\d+\/?$/.test(url.pathname);
}

/**
 * Cloudflare image-resize URLs wrap the original:
 *   /cdn-cgi/image/<options>/https://host/path   (absolute source)
 *   /cdn-cgi/image/<options>/path                (same-zone source)
 * Returns the original as a URL, or the input unchanged when it isn't one.
 */
export function unwrapCdnCgi(url) {
  const m = url.pathname.match(/^\/cdn-cgi\/image\/[^/]+\/(.+)$/);
  if (!m) return url;
  const rest = decodeURIComponent(m[1]) + url.search; // the query belongs to the inner URL
  try {
    if (/^https?:\/\//i.test(rest)) return new URL(rest);
    if (/^https?:\/[^/]/i.test(rest)) return new URL(rest.replace(/^(https?:)\//i, "$1//")); // a proxy collapsed the //
    return new URL(`/${rest.replace(/^\/+/, "")}`, url.origin);
  } catch {
    return url;
  }
}

/** Is this URL a listing photo on the HighSchoolTutors photo bucket? */
export function isHstPhoto(url) {
  return url.hostname.toLowerCase() === HST_PHOTOS_HOST && url.pathname.startsWith("/photos/");
}

/**
 * Decide what the admin's URL is. Throws ImportError on a bad URL.
 * Returns { kind: "listing" | "image", url }.
 */
export function resolveImportSource(input) {
  const url = checkUrl(input);
  if (isListingUrl(url)) return { kind: "listing", url };
  const unwrapped = unwrapCdnCgi(url);
  if (unwrapped !== url) return { kind: "image", url: checkUrl(unwrapped.href) };
  return { kind: "image", url };
}

/**
 * The next URL to fetch after a redirect, checked like the first one.
 * `hops` is how many redirects have already been followed.
 */
export function nextRedirect(currentUrl, location, hops) {
  if (hops >= MAX_REDIRECTS) throw new ImportError("Too many redirects.");
  if (!location) throw new ImportError("The link redirected nowhere.");
  let next;
  try {
    next = new URL(location, currentUrl);
  } catch {
    throw new ImportError("The link redirected to an invalid URL.");
  }
  return checkUrl(next.href);
}

// --- IP checks ---------------------------------------------------------------

function ipv4ToInt(ip) {
  return ip.split(".").reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

// [network, prefix length]
const BLOCKED_V4 = [
  ["0.0.0.0", 8],        // "this" network
  ["10.0.0.0", 8],       // private
  ["100.64.0.0", 10],    // carrier-grade NAT
  ["127.0.0.0", 8],      // loopback
  ["169.254.0.0", 16],   // link-local (cloud metadata lives here)
  ["172.16.0.0", 12],    // private
  ["192.0.0.0", 24],     // IETF protocol assignments
  ["192.0.2.0", 24],     // documentation
  ["192.88.99.0", 24],   // 6to4 relay
  ["192.168.0.0", 16],   // private
  ["198.18.0.0", 15],    // benchmarking
  ["198.51.100.0", 24],  // documentation
  ["203.0.113.0", 24],   // documentation
  ["224.0.0.0", 4],      // multicast
  ["240.0.0.0", 4],      // reserved + broadcast
].map(([net4, bits]) => [ipv4ToInt(net4), bits]);

function isBlockedV4(ip) {
  const n = ipv4ToInt(ip);
  return BLOCKED_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

/** Expand an IPv6 address to its 8 groups as numbers, or null. */
function ipv6Groups(ip) {
  let addr = ip.toLowerCase().split("%")[0];
  // A trailing dotted quad (::ffff:1.2.3.4) becomes two groups.
  const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    if (net.isIPv4(v4[1]) === false) return null;
    const n = ipv4ToInt(v4[1]);
    addr = addr.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array(Math.max(0, fill)).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function isBlockedV6(ip) {
  const g = ipv6Groups(ip);
  if (!g) return true;
  const embeddedV4 = () => `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;
  if (g.every((x) => x === 0)) return true;                                   // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;         // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isBlockedV4(embeddedV4()); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((x) => x === 0)) return true;                       // ::a.b.c.d (deprecated)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isBlockedV4(embeddedV4()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true;                                // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true;                                // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true;                                // fec0::/10 site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true;                                // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;                        // documentation
  if (g[0] === 0x2002) return isBlockedV4(`${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`); // 6to4
  return false;
}

/**
 * True when `ip` is anything other than a public unicast address: private,
 * loopback, link-local, multicast, reserved, documentation, or unparseable.
 */
export function isPrivateAddress(ip) {
  const kind = net.isIP(String(ip || ""));
  if (kind === 4) return isBlockedV4(ip);
  if (kind === 6) return isBlockedV6(ip);
  return true;
}

/**
 * A `lookup` for node:https that resolves the name and refuses the connection
 * if ANY address in the answer is not public. `resolve` is injectable for
 * tests; it defaults to dns.lookup with { all: true }.
 */
export function makeSafeLookup(resolve = (host, cb) => dns.lookup(host, { all: true, verbatim: true }, cb)) {
  return (hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const opts = typeof options === "object" && options ? options : {};
    resolve(hostname, (err, addresses) => {
      if (err) return cb(err);
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: net.isIP(addresses) }];
      if (!list.length) return cb(new ImportError("Could not reach that host."));
      if (list.some((a) => isPrivateAddress(a.address))) {
        return cb(new ImportError("Host not allowed."));
      }
      if (opts.all) return cb(null, list);
      cb(null, list[0].address, list[0].family);
    });
  };
}

// --- Fetching ----------------------------------------------------------------

const USER_AGENT = "Mozilla/5.0 (compatible; MatchTutorAdmin/1.0; profile photo import)";

/** One GET, no redirect following. Resolves { status, headers, body }. */
function getOnce(url, { maxBytes, deadline, accept, lookup }) {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new ImportError("The request timed out.", 504));
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const req = https.get(
      url,
      {
        lookup,
        headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Encoding": "identity" },
        agent: false, // a fresh socket per hop, so the lookup check always runs
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return finish(resolve, { status, headers: res.headers, body: Buffer.alloc(0) });
        }
        const declared = Number(res.headers["content-length"]);
        if (Number.isFinite(declared) && declared > maxBytes) {
          req.destroy();
          return finish(reject, new ImportError(maxBytes === MAX_IMAGE_BYTES ? "Image too large." : "That page is too large.", 413));
        }
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy();
            finish(reject, new ImportError(maxBytes === MAX_IMAGE_BYTES ? "Image too large." : "That page is too large.", 413));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => finish(resolve, { status, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", () => finish(reject, new ImportError("The download failed.", 502)));
      }
    );
    const timer = setTimeout(() => {
      req.destroy();
      finish(reject, new ImportError("The request timed out.", 504));
    }, remaining);
    req.on("error", (err) => finish(reject, err instanceof ImportError ? err : new ImportError("Could not reach that host.", 502)));
  });
}

/**
 * GET `url` (already checked), following up to MAX_REDIRECTS redirects by
 * hand. One deadline for the whole chain. Resolves { url, status, headers, body }.
 */
export async function safeFetch(url, { maxBytes, accept, deadline = Date.now() + TIMEOUT_MS, lookup = makeSafeLookup() } = {}) {
  let current = checkUrl(typeof url === "string" ? url : url.href);
  for (let hops = 0; ; hops++) {
    const res = await getOnce(current, { maxBytes, deadline, accept, lookup });
    if (res.status >= 300 && res.status < 400) {
      current = nextRedirect(current, res.headers.location, hops);
      continue;
    }
    return { url: current, ...res };
  }
}

/** Cloudflare's bot wall: a 403/503 page served by Cloudflare. */
export function isBotChallenge(status, headers, body) {
  if (status !== 403 && status !== 503 && status !== 429) return false;
  const server = String(headers?.server || "").toLowerCase();
  const text = body ? body.subarray(0, 8192).toString("utf8") : "";
  return server.includes("cloudflare") || /cf-wrapper|cf-chl|Attention Required!|Just a moment\.\.\./i.test(text);
}

// --- Listing parsing ---------------------------------------------------------

const decodeEntities = (s) =>
  String(s)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

/** Attributes of one start tag, lowercase names, decoded values. */
function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  const inner = tag.replace(/^<\s*[a-zA-Z0-9]+/, "").replace(/\/?>$/, "");
  let m;
  while ((m = re.exec(inner))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

const normName = (s) => decodeEntities(String(s || "")).replace(/\s+/g, " ").trim().toLowerCase().replace(/[.\s]+$/, "");

/** The listing's display name ("Edward C."), from the h1 or og:title. */
function listingName(html, metas) {
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const fromH1 = h1 ? h1[1].replace(/<[^>]*>/g, " ") : "";
  if (normName(fromH1)) return normName(fromH1);
  const og = metas.find((m) => (m.property || m.name) === "og:title")?.content;
  return normName(og || "");
}

/**
 * Absolute, unwrapped URL for a src/content value, or null. Only a srcset is
 * split into candidates, and only on a comma followed by whitespace: Cloudflare
 * resize URLs contain bare commas (width=400,height=400).
 */
function toPhotoUrl(value, pageUrl, { srcset = false } = {}) {
  if (!value) return null;
  let first = String(value).trim();
  if (srcset) first = first.split(/,\s+/)[0].trim().split(/\s+/)[0];
  if (!first || first.startsWith("data:")) return null;
  try {
    return unwrapCdnCgi(new URL(first, pageUrl));
  } catch {
    return null;
  }
}

/**
 * Find the tutor's photo on a HighSchoolTutors listing page. Only URLs on the
 * photos/ path of the photo bucket qualify, which rules out the signed-in
 * viewer's own avatar, decorative SVGs and map images. Preference:
 *   1. og:image, if it points at photos/;
 *   2. an <img> on photos/ whose alt is the listing's display name (when the
 *      page has a name, nothing else qualifies);
 *   3. with no name on the page, the only <img> on photos/.
 * Returns the photo URL as a string, or null when there is no unambiguous one.
 */
export function extractListingPhoto(html, pageUrl) {
  // Comments, scripts and styles hold text that looks like tags but isn't.
  const text = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, "");
  const metas = (text.match(/<meta\b[^>]*>/gi) || []).map(parseAttrs);

  const og = metas.find((m) => (m.property || m.name) === "og:image" || (m.property || m.name) === "og:image:secure_url");
  const ogUrl = toPhotoUrl(og?.content, pageUrl);
  if (ogUrl && isHstPhoto(ogUrl)) return ogUrl.href;

  const imgs = (text.match(/<img\b[^>]*>/gi) || [])
    .map(parseAttrs)
    .map((a) => {
      const src = a.src || a["data-src"];
      const url = src
        ? toPhotoUrl(src, pageUrl)
        : toPhotoUrl(a.srcset || a["data-srcset"], pageUrl, { srcset: true });
      return { alt: a.alt || "", url };
    })
    .filter((i) => i.url && isHstPhoto(i.url));
  if (!imgs.length) return null;

  // When the listing names its tutor, only a photo labelled with that name
  // counts: a lone photos/ image could be the signed-in viewer's own avatar.
  const name = listingName(text, metas);
  if (name) {
    const matches = (alt) => {
      const a = normName(alt);
      return !!a && (a === name || a.startsWith(`${name} `) || name.startsWith(`${a} `));
    };
    const named = imgs.find((i) => matches(i.alt));
    return named ? named.url.href : null;
  }
  const distinct = [...new Set(imgs.map((i) => i.url.href))];
  return distinct.length === 1 ? distinct[0] : null;
}

// --- Image checks ------------------------------------------------------------

/** "jpeg" | "png" | "webp" from the file's first bytes, else null. */
export function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return "png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

/**
 * Centre-crop to a square, AVATAR_PX × AVATAR_PX JPEG. sharp drops EXIF, ICC
 * and every other metadata block unless asked to keep them; .rotate() first
 * applies the EXIF orientation so the dropped tag doesn't leave it sideways.
 * JPEG because that is what the avatar crop modal stores (ImageCropModal).
 */
export async function reencodeAvatar(buf) {
  const type = sniffImageType(buf);
  if (!type) throw new ImportError("Not a supported image. Use a JPEG, PNG or WebP.", 415);
  let out;
  try {
    const img = sharp(buf, { failOn: "error", limitInputPixels: 50_000_000 });
    const meta = await img.metadata();
    // The decoder must agree with the magic bytes (no polyglots).
    if (meta.format !== type) throw new Error("format mismatch");
    out = await img
      .rotate()
      .resize(AVATAR_PX, AVATAR_PX, { fit: "cover", position: "centre" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new ImportError("Not a supported image. Use a JPEG, PNG or WebP.", 415);
  }
  return out;
}

// --- The whole import --------------------------------------------------------

/**
 * Admin's URL -> re-encoded avatar. Resolves
 *   { jpeg: Buffer, sourceUrl, imageUrl, host }
 * where sourceUrl is what the admin entered (the listing, for a listing) and
 * imageUrl the image actually fetched. Throws ImportError.
 */
export async function importAvatarFromUrl(input, { lookup } = {}) {
  const deadline = Date.now() + TIMEOUT_MS;
  const source = resolveImportSource(input);
  let imageUrl = source.url;

  if (source.kind === "listing") {
    const page = await safeFetch(source.url, { maxBytes: MAX_PAGE_BYTES, accept: "text/html", deadline, lookup });
    if (isBotChallenge(page.status, page.headers, page.body)) {
      throw new ImportError(
        "HighSchoolTutors blocked the request. Open the listing, right-click the photo, choose Copy Image Address and paste that here instead.",
        502
      );
    }
    if (page.status === 404) throw new ImportError("That listing was not found.", 404);
    if (page.status !== 200) throw new ImportError("Could not load that listing.", 502);
    const found = extractListingPhoto(page.body.toString("utf8"), page.url);
    if (!found) throw new ImportError("No profile photo found on that listing.", 404);
    imageUrl = checkUrl(found);
  }

  const res = await safeFetch(imageUrl, { maxBytes: MAX_IMAGE_BYTES, accept: "image/jpeg,image/png,image/webp", deadline, lookup });
  if (isBotChallenge(res.status, res.headers, res.body)) throw new ImportError("That site blocked the request.", 502);
  if (res.status === 404 || res.status === 403) throw new ImportError("That image was not found.", 404);
  if (res.status !== 200) throw new ImportError("Could not download that image.", 502);
  if (!sniffImageType(res.body)) throw new ImportError("Not a supported image. Use a JPEG, PNG or WebP.", 415);

  const jpeg = await reencodeAvatar(res.body);
  return {
    jpeg,
    sourceUrl: source.url.href,
    imageUrl: res.url.href,
    host: source.url.hostname.toLowerCase(),
  };
}
