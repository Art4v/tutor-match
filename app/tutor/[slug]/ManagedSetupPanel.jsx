"use client";

import { useCallback, useState } from "react";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { SupportingDocumentsModal, savedSummary, useSupportingDocs } from "@/components/SupportingDocuments";
import { MAX_NOTE_LENGTH } from "@/lib/tutorInvite";

const MAX_NOTE = MAX_NOTE_LENGTH; // mirrored by save_managed_note (0081)

const formatDate = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Sydney" })
    : "";

async function post(path, body) {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || "Something went wrong. Please try again." };
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: "Network error. Please try again." };
  }
}

/**
 * The managed tutor's side of setup (0081, reshaped by 0086), in the owner
 * card. Their profile is hidden and read-only until an admin publishes it;
 * this panel says so and holds the three things they can do:
 *
 *   * read the team's request for documents, when there is one;
 *   * add or remove private files and links at any time (the 0079 store), then
 *     press "Send to the team", which emails the admins;
 *   * rewrite their one note for the team (admins are emailed on each change).
 *
 * `setup` is get_my_managed_setup's row from the server:
 * { tutor_note, docs_requested_at, docs_request_message, docs_sent_at }.
 */
export function ManagedSetupPanel({ setup }) {
  const docs = useSupportingDocs(true);
  const [docsOpen, setDocsOpen] = useState(false);
  const closeDocs = useCallback(() => setDocsOpen(false), []);
  const [sentAt, setSentAt] = useState(setup?.docs_sent_at ?? null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  const [savedNote, setSavedNote] = useState(setup?.tutor_note ?? "");
  const [note, setNote] = useState(setup?.tutor_note ?? "");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);

  const requestedAt = setup?.docs_requested_at ?? null;
  const requestOpen = !!requestedAt && (!sentAt || new Date(sentAt) < new Date(requestedAt));

  const sendDocs = async () => {
    setSending(true);
    setSendError("");
    const r = await post("/api/managed-setup/documents-sent");
    setSending(false);
    if (!r.ok) {
      setSendError(r.error);
      return;
    }
    setSentAt(r.sentAt ?? new Date().toISOString());
  };

  const saveNote = async () => {
    setSavingNote(true);
    setNoteError("");
    setNoteSaved(false);
    const r = await post("/api/managed-setup/note", { note });
    setSavingNote(false);
    if (!r.ok) {
      setNoteError(r.error);
      return;
    }
    setSavedNote(r.note ?? "");
    setNote(r.note ?? "");
    setNoteSaved(true);
  };

  const noteDirty = note.trim() !== savedNote.trim();
  const count = docs.total;

  return (
    <div>
      <div className="flex items-start gap-2">
        <span className="shrink-0 mt-0.5" style={{ color: "var(--accent)" }}>
          <Icon name="clock" size={15} />
        </span>
        <div className="min-w-0">
          <h3 className="text-[14px] font-medium tracking-tight" style={{ color: "var(--ink)" }}>We&apos;re setting up your profile</h3>
          <p className="text-[12.5px] leading-[1.5] mt-0.5" style={{ color: "var(--ink-muted)" }}>
            Our team is building your profile. It stays hidden until we publish it, and we&apos;ll email you when it&apos;s live.
            After that it&apos;s yours to edit.
          </p>
        </div>
      </div>

      {requestOpen && setup?.docs_request_message && (
        <div className="mt-3 text-[12.5px] leading-[1.5] px-3 py-2.5" style={{ background: "var(--accent-softer)", border: "1px solid var(--accent-line)", borderRadius: 10, color: "var(--ink)" }}>
          <div className="font-medium">We need a few more documents{requestedAt ? ` (${formatDate(requestedAt)})` : ""}</div>
          <p className="mt-0.5 whitespace-pre-wrap break-words">{setup.docs_request_message}</p>
        </div>
      )}

      {/* Private files and links (0079 store), editable until Publish. */}
      <div className="mt-4" style={{ background: "var(--bg-soft)", border: "1px solid var(--paper-line)", borderRadius: 10, padding: 14 }}>
        <div className="flex items-start gap-3">
          <span
            className="shrink-0 flex items-center justify-center"
            style={{ width: 32, height: 32, borderRadius: 8, background: "var(--paper-card)", border: "1px solid var(--paper-line)", color: "var(--accent)" }}
          >
            <Icon name="file-text" size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[13px] font-medium" style={{ color: "var(--ink)" }}>Documents and links</h4>
            <p className="text-[12px] leading-[1.5] mt-0.5" style={{ color: "var(--ink-muted)" }}>
              A resume, certificates, results or links that help us set up your profile. Only our team sees them, and they&apos;re deleted once your profile is published.
            </p>
            <p className="text-[12px] font-medium mt-1.5" style={{ color: count > 0 || docs.busy ? "var(--accent)" : "var(--ink-graphite)" }}>
              {docs.loading ? "Loading…" : docs.busy ? "Uploading…" : savedSummary(docs, "Nothing added yet")}
              {!docs.busy && sentAt && count > 0 ? ` · sent to the team ${formatDate(sentAt)}` : ""}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" icon="upload" onClick={() => setDocsOpen(true)} disabled={docs.loading}>
            {count > 0 ? "Manage" : "Add files or links"}
          </Button>
          {count > 0 && (
            <Button type="button" size="sm" icon="send" onClick={sendDocs} disabled={sending || docs.busy}>
              {sending ? "Sending…" : "Send to the team"}
            </Button>
          )}
        </div>
        {sendError && <p className="mt-2 text-[12.5px]" style={{ color: "#DC2626" }} role="alert">{sendError}</p>}
        {docsOpen && (
          <SupportingDocumentsModal
            state={docs}
            onClose={closeDocs}
            title="Documents and links"
            note="Only MatchTutor admins can see these. They're deleted once your profile is published. Press Send to the team when you're done."
          />
        )}
      </div>

      {/* The one note for the team. */}
      <div className="mt-4">
        <label htmlFor="managed-note" className="block text-[12.5px] font-medium mb-1" style={{ color: "var(--ink)" }}>
          Note for the MatchTutor team
        </label>
        <p className="text-[12px] mb-1.5" style={{ color: "var(--ink-muted)" }}>
          Anything we should know or include. Only our team sees it, and you can change it at any time.
        </p>
        <textarea
          id="managed-note"
          value={note}
          onChange={(e) => { setNote(e.target.value.slice(0, MAX_NOTE)); setNoteSaved(false); }}
          rows={3}
          className="w-full px-3 py-2 text-[13px]"
          style={{ border: "1px solid var(--paper-line)", borderRadius: 10, outline: "none", resize: "vertical", color: "var(--ink)", background: "var(--paper-card)" }}
        />
        <div className="flex items-center gap-2 mt-1.5">
          <Button size="sm" variant="outline" onClick={saveNote} disabled={savingNote || !noteDirty}>
            {savingNote ? "Saving…" : "Save note"}
          </Button>
          {noteSaved && !noteDirty && (
            <span className="text-[11.5px] inline-flex items-center gap-1" style={{ color: "var(--accent)" }}>
              <Icon name="check" size={11} strokeWidth={3} /> Saved
            </span>
          )}
          <span className="ml-auto text-[11px] tabular-nums" style={{ color: "var(--ink-muted)" }}>{note.length}/{MAX_NOTE}</span>
        </div>
        {noteError && <p className="mt-1.5 text-[12.5px]" style={{ color: "#DC2626" }} role="alert">{noteError}</p>}
      </div>

      <p className="mt-3 text-[12px] leading-[1.5]" style={{ color: "var(--ink-muted)" }}>
        You can&apos;t edit your profile while we set it up. To take it back and do it yourself, go to{" "}
        <a href="/account" className="underline underline-offset-2">Account settings</a>.
      </p>
    </div>
  );
}
