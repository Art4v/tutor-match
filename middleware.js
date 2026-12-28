// ============================================================================
// Next.js middleware — refreshes the Supabase auth session cookie on every
// request. Pattern adapted from the official @supabase/ssr docs:
//   https://supabase.com/docs/guides/auth/server-side/nextjs
// ============================================================================

import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { homeFor } from "@/lib/roles";

export async function middleware(request) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Touching getUser() forces a token refresh when the session is near expiry.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // /admin (0074): a signed-out visitor goes to log in and comes straight back,
  // so an alert email's deep link survives the sign-in. This is the only place
  // that knows the full path (a layout can't see it). A signed-in non-admin is
  // 404'd by app/admin/layout.js, which is the real page gate.
  if (!user && isAdminPath(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  // Deferred role choice (0041): every new account is created with a NULL role
  // and MUST pass through /choose-role before doing anything else. Enforce that
  // here so it can't be skipped by navigating directly. profiles.role is the
  // source of truth; we read it under the caller's own RLS (self-read).
  if (user) {
    const { pathname } = request.nextUrl;
    const onChooser = pathname.startsWith("/choose-role");
    const onDisabled = pathname.startsWith("/account-disabled");
    // Signed-in users have no business on the sign-in/sign-up forms; they get
    // bounced to their own home surface below. Note /forgot-password and
    // /reset-password are deliberately NOT included: a recovery link mints a
    // real session before landing on /reset-password, so gating them on "is
    // logged in" would break password resets outright.
    const onAuthPage = pathname.startsWith("/login") || pathname.startsWith("/signup");
    // Paths a NULL-role (mid-signup) user must still reach: the chooser itself,
    // auth/API routes, and the policy pages they may want to read first. Also the
    // disabled screen — the disabled gate below takes precedence and parks them
    // there, so the role gate must not pull a NULL-role disabled user off it to
    // /choose-role (that ping-pong was an infinite redirect loop).
    // The company invite claim page (0063). A user claiming an invite has
    // role = null at that exact moment, so without this exemption the NULL-role
    // gate below bounces them to /choose-role — which does not offer Company,
    // and whose choose_role() now RAISES on it. That is a dead end. Worse,
    // redirectPreservingCookies clears url.search, so the bounce would destroy
    // the invite token on the way past.
    const onCompanyClaim = pathname.startsWith("/centres/claim");
    const exempt =
      onChooser ||
      onDisabled ||
      onCompanyClaim ||
      pathname.startsWith("/auth") ||
      pathname.startsWith("/api") ||
      pathname.startsWith("/terms-of-service") ||
      pathname.startsWith("/privacy-policy") ||
      pathname.startsWith("/blog") ||
      pathname.startsWith("/tutors") ||
      pathname.startsWith("/forgot-password") ||
      pathname.startsWith("/reset-password");

    // Paths a DISABLED user must still reach: the disabled screen itself, auth
    // routes (so Log out works), and the policy pages. Everything else (incl.
    // /api — messaging is DB-frozen for disabled users anyway) redirects to the
    // disabled screen.
    const disabledExempt =
      onDisabled ||
      pathname.startsWith("/auth") ||
      pathname.startsWith("/api") ||
      pathname.startsWith("/terms-of-service") ||
      pathname.startsWith("/privacy-policy") ||
      pathname.startsWith("/blog") ||
      pathname.startsWith("/tutors");

    // We only need the profile when a redirect is possible: an enforceable page
    // (to push NULL-role/disabled users to their gate), the chooser, the auth
    // pages (to push signed-in users off them), or the disabled screen itself
    // (to push re-enabled users back out).
    if (!exempt || onChooser || onAuthPage || !disabledExempt || onDisabled) {
      // Fail open: on any read error the fields are undefined and we don't
      // redirect, so a transient DB blip can never trap a user.
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, status")
        .eq("id", user.id)
        .maybeSingle();
      const role = profile?.role;
      const status = profile?.status;

      // Disabled gate takes precedence over the role gate.
      if (status === "disabled" && !disabledExempt) {
        return redirectPreservingCookies(request, response, "/account-disabled");
      }
      if (status && status !== "disabled" && onDisabled) {
        // Re-enabled while sitting on the disabled screen — send them home.
        return redirectPreservingCookies(request, response, "/");
      }

      if (role === null && !exempt) {
        // Hasn't chosen yet — send them to the gate (carry over refreshed cookies).
        return redirectPreservingCookies(request, response, "/choose-role");
      }
      // Pages that have nothing left to offer a signed-in user with a role: the
      // chooser (they already chose) and the login/signup forms (they're already
      // in). Send them to their home instead. Last, so the disabled and NULL-role
      // gates above still win for the users they cover.
      if (role && (onChooser || onAuthPage)) {
        return redirectPreservingCookies(request, response, homeFor(role));
      }
    }
  }

  if (request.nextUrl.pathname === "/browse") {
    response = withBrowseSeed(request, response);
  }

  return response;
}

// /browse breaks equal-score ties with a seeded shuffle (lib/ranking.js). The
// seed rides in a cookie, minted here so the very first render already has it
// (a server component can't set cookies, and a client-side URL rewrite meant
// every load rendered twice). A document request (hard load / refresh) rolls a
// fresh seed so the order reshuffles; a soft navigation (RSC fetch: paging,
// filter changes, prefetch) keeps it, so paging is a true continuation.
// Next strips the RSC header and `_rsc` query before middleware sees them, so a
// document load is recognised by what the browser sends for navigations only.
const BROWSE_SEED = "browse_seed";

function isDocumentLoad(request) {
  const mode = request.headers.get("sec-fetch-mode");
  if (mode) return mode === "navigate";
  return (request.headers.get("accept") ?? "").includes("text/html");
}

function withBrowseSeed(request, response) {
  if (!isDocumentLoad(request) && request.cookies.has(BROWSE_SEED)) return response;

  const seed = String(1 + Math.floor(Math.random() * 0x7ffffffe));
  // Set on the request so this render reads it, then rebuild the response to
  // forward it, carrying over any auth cookies the session refresh already set.
  request.cookies.set(BROWSE_SEED, seed);
  const next = NextResponse.next({ request });
  response.cookies.getAll().forEach((cookie) => next.cookies.set(cookie));
  next.cookies.set(BROWSE_SEED, seed, { path: "/browse", httpOnly: true, sameSite: "lax" });
  return next;
}

function isAdminPath(pathname) {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

// Redirect while keeping the auth cookies the session refresh just set on
// `refreshed` — otherwise the redirect response would drop the rotated token.
function redirectPreservingCookies(request, refreshed, path) {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  refreshed.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}

export const config = {
  matcher: [
    // Run on every request except static assets, image optimization, the
    // crawler files (robots.txt, sitemap.xml, llms.txt, llms-full.txt), which
    // are public, cached and need no session refresh, and the Quick join page
    // (exactly /quick-join, 0077; /join is its old address, which only
    // redirects). It is a static file that talks to our server only on
    // submit; skipping middleware means a crawler loading it costs no
    // function run and no Supabase call (the Oct 2026 meta-externalagent
    // outage was middleware + uncached pages). /quick-join/details keeps
    // middleware. /data/suburbs.json is the static ODbL copy of the
    // OpenStreetMap place file and needs no session either.
    // /book/<token> and /lesson/<token> (0090) are for students with no
    // account: the token is the authorization, so there is no session to
    // refresh and no gate to apply. /calendar/<token> (0093) is the same, and
    // is fetched by calendar apps, which never have one.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|llms.txt|llms-full.txt|data/suburbs.json|book/|lesson/|calendar/|join$|quick-join$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
