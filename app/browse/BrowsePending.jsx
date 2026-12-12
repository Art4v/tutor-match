"use client";

// Feedback for /browse navigations that change only the query string (filters,
// sort, chips, pagination). app/browse/loading.js does not cover these: the
// App Router keeps the current page on screen during a same-route transition
// rather than showing the loading fallback. So these navigations run inside
// one shared transition, and the results column fades while it is pending.
//
// Everything that navigates within /browse goes through `useBrowseNavigate()`
// (BrowseFilters, BrowseSortAndChips) or renders a `BrowseLink` (pagination).

import { createContext, useCallback, useContext, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const BrowsePendingContext = createContext(null);

export function BrowsePendingProvider({ children }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const navigate = useCallback(
    (href, { replace = false, scroll = true } = {}) => {
      startTransition(() => {
        if (replace) router.replace(href, { scroll });
        else router.push(href, { scroll });
      });
    },
    [router]
  );

  return (
    <BrowsePendingContext.Provider value={{ navigate, isPending }}>
      {children}
    </BrowsePendingContext.Provider>
  );
}

export function useBrowseNavigate() {
  const ctx = useContext(BrowsePendingContext);
  const router = useRouter();
  if (ctx) return ctx.navigate;
  // Outside the provider: navigate without the pending fade.
  return (href, { replace = false, scroll = true } = {}) => {
    if (replace) router.replace(href, { scroll });
    else router.push(href, { scroll });
  };
}

/** The results column: fades and ignores clicks while a navigation is pending. */
export function BrowsePendingRegion({ children, className = "" }) {
  const isPending = useContext(BrowsePendingContext)?.isPending ?? false;
  return (
    <div
      className={className}
      aria-busy={isPending}
      style={{
        opacity: isPending ? 0.5 : 1,
        pointerEvents: isPending ? "none" : undefined,
        transition: "opacity 150ms ease",
      }}
    >
      {children}
    </div>
  );
}

/** A Link whose navigation runs in the shared transition (pagination). */
export function BrowseLink({ href, children, ...rest }) {
  const navigate = useBrowseNavigate();
  return (
    <Link
      href={href}
      {...rest}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </Link>
  );
}
