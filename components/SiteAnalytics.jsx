"use client";
import { Analytics } from "@vercel/analytics/next";

// Vercel Analytics, minus the booking pages (0090). A /book/ or /lesson/ URL
// holds a private token, and the event carries the path as well as the URL, so
// the whole event is dropped rather than rewritten.
const PRIVATE = /\/(book|lesson)\/[0-9a-f]/;

function beforeSend(event) {
  return PRIVATE.test(event.url) ? null : event;
}

export function SiteAnalytics() {
  return <Analytics beforeSend={beforeSend} />;
}
