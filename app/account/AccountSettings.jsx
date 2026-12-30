"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { validatePassword } from "@/lib/password";
import { PasswordChecklist } from "@/components/PasswordChecklist";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { uploadProfileImage } from "@/lib/supabase/storage";
import { ImageCropModal } from "@/components/ImageCropModal";
import { ConfirmModal } from "@/components/ConfirmModal";

const DELETE_WORD = "DELETE";

export function AccountSettings({
  userEmail,
  userId,
  role,
  fullName,
  initialAvatarUrl,
  managed = false,
  initialEmailPrefs = { notifications: true, announcements: true },
}) {
  const isStudent = role === "student";
  const router = useRouter();
  const supabaseRef = useRef(null);
  if (!supabaseRef.current) supabaseRef.current = createSupabaseBrowserClient();
  const supabase = supabaseRef.current;

  const [toast, setToast] = useState(null); // { kind: 'ok' | 'warn' | 'error', text }
  const showToast = (kind, text, ms = 2400) => {
    setToast({ kind, text });
    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(() => setToast(null), ms);
  };

  // --- Change password ------------------------------------------------------
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [pwTouched, setPwTouched] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [changing, setChanging] = useState(false);
  const [pwError, setPwError] = useState(null);

  const pw = validatePassword(password);
  const confirmMismatch = confirm.length > 0 && confirm !== password;

  const onChangePassword = async (e) => {
    e.preventDefault();
    setPwError(null);

    if (!current) {
      setPwError("Enter your current password.");
      return;
    }
    if (!pw.valid) {
      setPwTouched(true);
      setPwError("Please choose a password that meets all the requirements below.");
      return;
    }
    if (password !== confirm) {
      setPwError("The two new passwords don't match.");
      return;
    }
    if (password === current) {
      setPwError("Your new password must be different from your current one.");
      return;
    }

    setChanging(true);
    // Re-verify the current password before letting the session change it. This
    // refreshes the same session, so it's non-destructive.
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: userEmail,
      password: current,
    });
    if (signInError) {
      setChanging(false);
      setPwError("Current password is incorrect.");
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({ password });
    setChanging(false);
    if (updateError) {
      setPwError(updateError.message);
      return;
    }
    setCurrent("");
    setPassword("");
    setConfirm("");
    setPwTouched(false);
    showToast("ok", "Password updated", 2000);
  };

  // --- Delete account -------------------------------------------------------
  const [confirmText, setConfirmText] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const typedConfirm = confirmText.trim() === DELETE_WORD;
  const canDelete = typedConfirm && !deleting;

  // The "Delete my account" button no longer deletes directly — it opens a final
  // confirmation modal, and onDeleteAccount only runs from that modal's confirm.
  const onDeleteAccount = async () => {
    if (!canDelete) return;
    setDeleting(true);
    // Through a route, which removes private verification documents first (0079).
    let errorMessage = "";
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        errorMessage = data?.error || "Couldn't delete your account. Please try again.";
      }
    } catch {
      errorMessage = "Network error. Please try again.";
    }
    if (errorMessage) {
      setDeleting(false);
      setConfirmOpen(false);
      showToast("error", errorMessage, 4000);
      return;
    }
    // The auth.users row (and everything cascading off it) is gone; clear the
    // local session cookie and send them home. Use `local` scope (no doomed
    // server round-trip for a user that no longer exists) and never let a
    // signOut failure strand the user on a page for a deleted account.
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      /* session is already invalid server-side — navigate regardless */
    }
    router.push("/");
    router.refresh();
  };

  return (
    <div className="bg-[color:var(--paper-card)] min-h-screen pb-32 md:pb-12">
      <div className="max-w-[760px] mx-auto px-6 pt-10">
        <div className="mb-7">
          <h1 className="text-[40px] leading-none" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.025em" }}>
            {isStudent ? "Profile & account" : "Account"}
          </h1>
          <p className="text-[14px] text-slate-500 mt-1">
            {isStudent
              ? "Manage your profile, sign-in password and account."
              : "Manage your sign-in password and account."}
          </p>
        </div>

        {/* Sections, not cards: each has a heading, its content and a bottom
            rule. Delete account comes last with an error-coloured heading. */}
        <div className="border-t border-[color:var(--paper-line)]">
          {/* Profile photo (students only) ---------------------------------- */}
          {isStudent && (
            <ProfilePhotoCard
              supabase={supabase}
              userId={userId}
              fullName={fullName}
              initialUrl={initialAvatarUrl}
              showToast={showToast}
            />
          )}

          {/* Change password ------------------------------------------------ */}
          <Card>
            <SectionHeader
              icon="lock"
              title="Change password"
              subtitle="Update the password you use to log in."
            />
            <form onSubmit={onChangePassword} className="space-y-5">
              <Field label="Current password">
                <Input
                  type="password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  placeholder="Your current password"
                  autoComplete="current-password"
                />
              </Field>

              <Field label="New password">
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setPwTouched(true)}
                  placeholder="At least 8 characters"
                  minLength={8}
                  autoComplete="new-password"
                  aria-invalid={pwTouched && !pw.valid}
                />
                <PasswordChecklist password={password} show={pwTouched || password.length > 0} />
              </Field>

              <Field label="Confirm new password">
                <Input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                  aria-invalid={confirmMismatch}
                />
                {confirmMismatch && (
                  <p className="mt-2 text-[12.5px]" style={{ color: "#DC2626" }}>
                    The two passwords don&rsquo;t match.
                  </p>
                )}
              </Field>

              {pwError && (
                <div
                  className="px-3 py-2 text-[13px] text-red-700"
                  style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8 }}
                >
                  {pwError}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" disabled={changing}>
                {changing ? "Updating password…" : "Update password"}
              </Button>
            </form>
          </Card>

          {/* Email notifications (0096) ------------------------------------ */}
          <EmailPrefsCard supabase={supabase} userId={userId} initial={initialEmailPrefs} showToast={showToast} />

          {/* Profile management (admin-managed tutors only, 0076) ---------- */}
          {managed && <ManagedProfileCard showToast={showToast} />}

          {/* Delete account ------------------------------------------------- */}
          <section className="py-6">
            <header className="mb-4">
              <div>
                <h2 className="text-[18px] font-light tracking-tight" style={{ color: "#B91C1C" }}>
                  Delete account
                </h2>
                <p className="text-[13px] text-slate-500 mt-1">
                  This permanently deletes your account, profile, and all associated data.
                  This cannot be undone.
                </p>
              </div>
            </header>

            <Field label={`Type ${DELETE_WORD} to confirm`}>
              <Input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={DELETE_WORD}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={!typedConfirm}
                className="inline-flex items-center justify-center gap-2 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "#DC2626",
                  color: "#fff",
                  border: "1px solid #DC2626",
                  padding: "11px 20px",
                  fontSize: 15,
                  height: 44,
                  borderRadius: 10,
                  cursor: typedConfirm ? "pointer" : "not-allowed",
                  letterSpacing: "-0.005em",
                }}
              >
                <Icon name="trash" size={15} />
                Delete my account
              </button>
            </div>
          </section>
        </div>
      </div>

      {confirmOpen && (
        <DeleteConfirmModal
          deleting={deleting}
          onCancel={() => { if (!deleting) setConfirmOpen(false); }}
          onConfirm={onDeleteAccount}
        />
      )}

      {toast && (
        <div
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 text-[13.5px] inline-flex items-center gap-2"
          style={{
            background: toast.kind === "error" ? "#B91C1C" : toast.kind === "warn" ? "#92400E" : "var(--ink)",
            color: "#fff",
            borderRadius: 999,
            boxShadow: "0 10px 30px rgba(0,30,30,0.2)",
            maxWidth: "calc(100vw - 32px)",
          }}
        >
          <Icon name={toast.kind === "ok" ? "check" : toast.kind === "warn" ? "shield" : "x"} size={14} strokeWidth={3} />
          <span className="truncate">{toast.text}</span>
        </div>
      )}
    </div>
  );
}

// Tutors in managed setup (0076, 0081): take the profile back before setup
// finishes. Final from here (Quick join is the only way back in), so it
// confirms first and spells out what is lost. The card is gone once Verify
// tutor ends setup, since nothing is managed after that.
function ManagedProfileCard({ showToast }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const onConfirm = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/account/management/opt-out", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBusy(false);
        setOpen(false);
        showToast("error", data?.error || "Couldn't update this. Please try again.", 4000);
        return;
      }
      setOpen(false);
      showToast("ok", "You now manage your own profile", 2600);
      router.refresh();
    } catch {
      setBusy(false);
      setOpen(false);
      showToast("error", "Network error. Please try again.", 4000);
    }
  };

  return (
    <Card>
      <SectionHeader
        icon="shield-check"
        title="Profile management"
        subtitle="The MatchTutor team is setting up your tutor profile for you."
      />
      <p className="text-[13.5px] text-slate-600 leading-[1.6]">
        While this is on, our team edits your profile and it stays hidden. When it is ready we verify you and
        publish it, and from then on the profile is yours to manage.
      </p>
      <div className="mt-5">
        <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
          Set up my profile myself
        </Button>
      </div>
      {open && (
        <ConfirmModal
          title="Set up your profile yourself?"
          body="You'll edit your profile yourself from now on, and choose when it is shown. You won't be verified, so you'll need to request verification when you're ready. Your note to our team will be deleted. Any documents and links you added stay with you as supporting documents for that request. You can't turn this back on from here."
          confirmLabel="Set up my profile myself"
          confirmingLabel="Saving…"
          busy={busy}
          onCancel={() => { if (!busy) setOpen(false); }}
          onConfirm={onConfirm}
        />
      )}
    </Card>
  );
}

// Which emails we send (0096). Two switches, both on by default, each saved
// the moment it is flipped: the user's own profiles row, through the
// "profile self update" policy. The in-app notification arrives either way.
const EMAIL_PREFS = [
  {
    key: "notifications",
    column: "email_notifications",
    title: "Account activity",
    detail: "New messages, lesson requests, reviews, and decisions from our team about your account.",
  },
  {
    key: "announcements",
    column: "email_announcements",
    title: "New features",
    detail: "Occasional news about new tools on MatchTutor.",
  },
];

function EmailPrefsCard({ supabase, userId, initial, showToast }) {
  const [prefs, setPrefs] = useState(initial);
  const [saving, setSaving] = useState(null); // key being saved

  const toggle = async (pref) => {
    const next = !prefs[pref.key];
    setSaving(pref.key);
    setPrefs((p) => ({ ...p, [pref.key]: next }));
    const { error } = await supabase.from("profiles").update({ [pref.column]: next }).eq("id", userId);
    setSaving(null);
    if (error) {
      setPrefs((p) => ({ ...p, [pref.key]: !next }));
      showToast("error", "Couldn't save this. Please try again.", 4000);
      return;
    }
    showToast("ok", next ? "Emails turned on" : "Emails turned off", 2000);
  };

  return (
    <Card>
      <SectionHeader
        title="Email notifications"
        subtitle="Choose which emails we send you. You still get every notification on the site."
      />
      <ul className="border-t border-[color:var(--paper-line)]">
        {EMAIL_PREFS.map((pref) => {
          const on = prefs[pref.key];
          return (
            <li key={pref.key} className="border-b border-[color:var(--paper-line)]">
              <button
                type="button"
                role="switch"
                aria-checked={on}
                disabled={saving === pref.key}
                onClick={() => toggle(pref)}
                className="w-full flex items-center justify-between gap-4 text-left py-4"
              >
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium text-slate-800">{pref.title}</span>
                  <span className="block text-[13px] text-slate-500 mt-0.5 leading-[1.5]">{pref.detail}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="relative shrink-0 rounded-full"
                  style={{
                    width: 38,
                    height: 22,
                    background: on ? "var(--accent)" : "var(--paper-line)",
                    transition: "background 160ms ease-out",
                  }}
                >
                  <span
                    className="absolute top-1/2 rounded-full bg-white shadow-sm"
                    style={{
                      width: 16,
                      height: 16,
                      transform: `translateY(-50%) translateX(${on ? 19 : 3}px)`,
                      transition: "transform 160ms ease-out",
                    }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[12.5px] text-slate-500 mt-3 leading-[1.5]">
        Emails to confirm your address or reset your password are always sent.
      </p>
    </Card>
  );
}

// --- Local design primitives (kept inline, matching settings/auth cards) ----

// A flat section: content, then a rule before the next one. No box.
function Card({ children }) {
  return <section className="border-b border-[color:var(--paper-line)] py-6">{children}</section>;
}

function SectionHeader({ title, subtitle, icon }) {
  return (
    <header className="mb-5">
      <h2 className="text-[18px] font-light text-slate-800 tracking-tight flex items-center gap-2">
        {title}
      </h2>
      {subtitle && <p className="text-[13px] text-slate-500 mt-1">{subtitle}</p>}
    </header>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <div className="text-[12.5px] font-medium text-slate-900 uppercase tracking-wider mb-2.5">
        {label}
      </div>
      {children}
    </label>
  );
}

function Input(props) {
  return (
    <input
      {...props}
      className="w-full h-10 px-3 text-[14px] text-slate-900 placeholder:text-slate-400 outline-none"
      style={{
        border: "1px solid var(--paper-line)",
        borderRadius: 8,
        background: "var(--paper-card)",
        transition: "border-color 180ms ease-out, box-shadow 180ms ease-out",
      }}
    />
  );
}

// Student-only profile card: name + photo. Both persist immediately (no global
// Save bar on /account). The photo reuses the tutor avatar pipeline
// (uploadProfileImage → profile-images bucket, ImageCropModal) writing to
// student_profiles.avatar_url; the name writes profiles.full_name (the "profile
// self update" RLS policy scopes it to the caller). router.refresh() propagates
// a name change to the TopNav chip + greeting.
function ProfilePhotoCard({ supabase, userId, fullName, initialUrl, showToast }) {
  const router = useRouter();
  const inputRef = useRef(null);
  const [url, setUrl] = useState(initialUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);

  // Name editor. `savedName` tracks the committed value for the dirty check;
  // `name` is the live input.
  const [name, setName] = useState(fullName ?? "");
  const [savedName, setSavedName] = useState(fullName ?? "");
  const [savingName, setSavingName] = useState(false);
  const [nameErr, setNameErr] = useState(null);
  const trimmedName = name.trim();
  const nameDirty = trimmedName !== savedName.trim();

  const onSaveName = async () => {
    if (!userId) { setNameErr("Sign in again to save."); return; }
    if (!trimmedName) { setNameErr("Please enter your name."); return; }
    if (!nameDirty) return;
    setSavingName(true);
    setNameErr(null);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: trimmedName })
      .eq("id", userId);
    setSavingName(false);
    if (error) { setNameErr(error.message || "Couldn't save your name."); return; }
    setSavedName(trimmedName);
    setName(trimmedName);
    showToast("ok", "Name updated", 2000);
    router.refresh();
  };

  const onPick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // let the same file be re-picked after a remove
    if (!file) return;
    if (!userId) { setErr("Sign in again to upload."); return; }
    if (!file.type?.startsWith("image/")) { setErr("Please choose an image file."); return; }
    setErr(null);
    setPendingFile(file);
  };

  const persist = async (nextUrl) => {
    const { error } = await supabase
      .from("student_profiles")
      .update({ avatar_url: nextUrl })
      .eq("id", userId);
    return error;
  };

  const onCropConfirm = async (croppedFile) => {
    setPendingFile(null);
    setBusy(true);
    setErr(null);
    const res = await uploadProfileImage(supabase, userId, "avatar", croppedFile);
    if (!res.ok) { setBusy(false); setErr(res.error); return; }
    const error = await persist(res.url);
    setBusy(false);
    if (error) { setErr(error.message || "Couldn't save your photo."); return; }
    setUrl(res.url);
    showToast("ok", "Profile photo updated", 2000);
  };

  const onRemove = async () => {
    setBusy(true);
    setErr(null);
    const error = await persist(null);
    setBusy(false);
    if (error) { setErr(error.message || "Couldn't remove your photo."); return; }
    setUrl(null);
    showToast("ok", "Profile photo removed", 2000);
  };

  return (
    <Card>
      <SectionHeader
        icon="user"
        title="Profile"
        subtitle="Your name and photo. This is how tutors recognise you."
      />

      <Field label="Full name">
        <Input
          type="text"
          value={name}
          onChange={(e) => { setName(e.target.value); setNameErr(null); }}
          placeholder="Your name"
          autoComplete="name"
          maxLength={80}
        />
        {nameErr && <div className="text-[12px] text-rose-600 mt-2">{nameErr}</div>}
      </Field>
      <div className="mt-3 mb-6">
        <Button
          variant="outline"
          size="sm"
          onClick={onSaveName}
          disabled={savingName || !nameDirty || !trimmedName}
        >
          {savingName ? "Saving…" : "Save name"}
        </Button>
      </div>

      <div style={{ borderTop: "1px solid var(--paper-line)" }} className="pt-6">
      <div className="text-[12.5px] font-medium text-slate-900 uppercase tracking-wider mb-3">
        Profile photo
      </div>
      <div className="flex items-center gap-4">
        <div
          className="shrink-0 overflow-hidden flex items-center justify-center text-white font-medium"
          style={{
            width: 64,
            height: 64,
            borderRadius: "50%",
            border: "1px solid var(--paper-line)",
            background: url ? "var(--bg-soft)" : "var(--ink)",
          }}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="Profile photo preview" className="w-full h-full object-cover" />
          ) : (
            <Icon name="grad-cap" size={30} />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <input ref={inputRef} type="file" accept="image/*" onChange={onPick} className="hidden" />
            <Button variant="outline" size="sm" icon="upload" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? "Saving…" : url ? "Replace" : "Upload"}
            </Button>
            {url && !busy && (
              <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button>
            )}
          </div>
          {err && <div className="text-[12px] text-rose-600 mt-2">{err}</div>}
        </div>
      </div>
      </div>
      <ImageCropModal
        open={!!pendingFile}
        file={pendingFile}
        aspect={1}
        cropShape="round"
        maxOutputPx={1024}
        title="Crop profile photo"
        onCancel={() => setPendingFile(null)}
        onConfirm={onCropConfirm}
      />
    </Card>
  );
}

// Final "are you absolutely sure?" gate, shown after the user has typed DELETE
// and clicked the red button. Backdrop click + Escape cancel (unless mid-delete).
function DeleteConfirmModal({ deleting, onCancel, onConfirm }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !deleting) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleting, onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: "rgba(0,30,30,0.5)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-confirm-title"
      onClick={onCancel}
    >
      <div
        className="bg-[color:var(--paper-card)] w-full"
        style={{
          maxWidth: 420,
          borderRadius: "var(--radius-card)",
          padding: 24,
          boxShadow: "0 24px 60px rgba(0,30,30,0.28)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span
            className="inline-flex items-center justify-center shrink-0"
            style={{ width: 36, height: 36, borderRadius: 999, background: "#FEE2E2", color: "#DC2626" }}
          >
            <Icon name="alert-triangle" size={18} />
          </span>
          <div>
            <h2
              id="delete-confirm-title"
              className="text-[17px] font-light tracking-tight"
              style={{ color: "#B91C1C" }}
            >
              Delete your account?
            </h2>
            <p className="text-[13.5px] text-slate-600 mt-1.5">
              This is permanent. Your account, profile, and all associated data will be
              erased immediately and cannot be recovered.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 mt-6">
          <Button variant="outline" size="md" onClick={onCancel} disabled={deleting}>
            Cancel
          </Button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="inline-flex items-center justify-center gap-2 font-medium disabled:opacity-60 disabled:cursor-not-allowed"
            style={{
              background: "#DC2626",
              color: "#fff",
              border: "1px solid #DC2626",
              padding: "9px 16px",
              fontSize: 14,
              height: 40,
              borderRadius: 10,
              cursor: deleting ? "not-allowed" : "pointer",
              letterSpacing: "-0.005em",
            }}
          >
            <Icon name="trash" size={14} />
            {deleting ? "Deleting…" : "Yes, delete my account"}
          </button>
        </div>
      </div>
    </div>
  );
}
