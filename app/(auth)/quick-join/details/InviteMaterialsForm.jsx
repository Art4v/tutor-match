"use client";

// Optional documents for a Quick join tutor: files (resumes, certificates),
// links and a note for the team. PRIVATE: only MatchTutor admins see them, as
// source material for the profile. Since 0086 the files and links are the
// tutor's private supporting documents (0079): each one is saved the moment it
// is added, through the same panel the tutor uses later from their profile, so
// nothing is lost if they leave. Continue records the note; Skip just moves on.
// Either way they can add more from their profile until the profile is published.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { SupportingDocumentsPanel, useSupportingDocs } from "@/components/SupportingDocuments";
import { MAX_NOTE_LENGTH } from "@/lib/tutorInvite";

export default function InviteMaterialsForm() {
  const router = useRouter();
  const docs = useSupportingDocs(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const finish = async (skip) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/join/materials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: skip ? "" : note.trim() }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBusy(false);
        return setError(payload?.error ?? "Could not save. Please try again.");
      }
    } catch {
      setBusy(false);
      return setError("Could not save. Please try again.");
    }
    router.push("/profile");
    router.refresh();
  };

  return (
    <div
      className="w-full max-w-[520px] bg-[color:var(--paper-card)]"
      style={{
        border: "1px solid var(--paper-line)",
        borderRadius: "var(--radius-card)",
        padding: 32,
        boxShadow: "0 30px 80px -40px rgba(0,30,30,0.18)",
      }}
    >
      <h1 className="text-[36px] leading-none" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.025em" }}>
        Help us build your profile.
      </h1>
      <p className="text-[14px] text-slate-500 mt-2 leading-[1.55]">
        Attach anything that helps us set up your profile, like a resume or certificates, and links such as
        LinkedIn or a portfolio, and add a note if there is anything we should know. Only the MatchTutor team
        can see these, and they are deleted once your profile is published. Everything here is highly
        recommended, and you can add more later from your profile.
      </p>

      <section className="mt-6">
        <div className="text-[12.5px] font-medium text-slate-900 uppercase tracking-wider mb-2.5">Documents and links</div>
        {docs.loading ? (
          <p className="text-[13px] text-slate-500">Loading…</p>
        ) : (
          <SupportingDocumentsPanel state={docs} />
        )}
      </section>

      <section className="mt-6">
        <label htmlFor="invite-note" className="block text-[12.5px] font-medium text-slate-900 uppercase tracking-wider mb-2.5">
          Note for our team
        </label>
        <textarea
          id="invite-note"
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE_LENGTH))}
          rows={4}
          placeholder="Subjects you most want to teach, your rate, when you're available, anything you want on your profile."
          className="w-full px-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none"
          style={{ border: "1px solid var(--paper-line)", borderRadius: 8, background: "var(--paper-card)", resize: "vertical" }}
        />
        <div className="text-right text-[11.5px] text-slate-400 tabular-nums">
          {note.length}/{MAX_NOTE_LENGTH}
        </div>
      </section>

      {error && (
        <div className="mt-5 px-3 py-2 text-[13px] text-red-700" style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8 }}>
          {error}
        </div>
      )}

      <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2.5">
        <Button type="button" variant="outline" size="lg" full disabled={busy || docs.busy} onClick={() => finish(true)}>
          Skip for now
        </Button>
        <Button type="button" variant="primary" size="lg" full disabled={busy || docs.busy} onClick={() => finish(false)}>
          {busy ? "Saving…" : docs.busy ? "Uploading…" : "Continue"}
        </Button>
      </div>
    </div>
  );
}
