import { NextResponse } from "next/server";

// Errors 0090 raises on purpose carry a hint and a message written for people;
// anything else is logged and stays generic.
export function bookingErrorResponse(error, tag, extra = {}) {
  if (error.hint || error.code === "23P01") {
    const hint = error.hint || "slot_taken";
    const status = hint === "bad_link" ? 404 : hint === "slot_taken" ? 409 : 400;
    const message = error.hint ? error.message : "Someone has just taken that time.";
    return NextResponse.json({ error: message, hint, ...extra }, { status });
  }
  console.error(`[${tag}] failed:`, error);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
