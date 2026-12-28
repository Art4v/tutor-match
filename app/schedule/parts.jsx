"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { lockScroll, unlockScroll } from "@/lib/scrollLock";

// Small shared pieces of the /schedule screens.

export const inputClass = "h-10 px-3 text-[14.5px] text-slate-900 bg-white w-full min-w-0";
export const inputStyle = { border: "1px solid var(--line-strong)", borderRadius: 8 };
export const rule = { borderColor: "var(--paper-line)" };

export function Labelled({ label, hint, children }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[13px] font-medium text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[12.5px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

export function Heading({ children }) {
  return <h2 className="text-[21px]" style={{ color: "var(--ink-graphite)", fontWeight: 300, letterSpacing: "-0.01em" }}>{children}</h2>;
}

export function ErrorText({ children }) {
  return children ? <p role="alert" className="text-[14px] mt-3" style={{ color: "#B91C1C" }}>{children}</p> : null;
}

export function TextButton({ children, onClick, danger, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-9 text-[14px] disabled:opacity-50"
      style={{ color: danger ? "#B91C1C" : "var(--accent)" }}
    >
      {children}
    </button>
  );
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    lockScroll();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      unlockScroll();
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:px-4" style={{ background: "rgba(0,30,30,0.5)" }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white w-full sm:max-w-[460px] max-h-[90vh] overflow-y-auto p-6"
        style={{ borderRadius: "var(--radius-card)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <Heading>{title}</Heading>
          <button type="button" aria-label="Close" onClick={onClose} className="w-10 h-10 -mr-2 -mt-1.5 inline-flex items-center justify-center text-slate-500">
            <Icon name="x" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "Copy", variant = "outline", size = "md" }) {
  const [state, setState] = useState(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied");
    } catch {
      setState("Couldn't copy");
    }
    setTimeout(() => setState(null), 2000);
  };
  return <Button variant={variant} size={size} icon="copy" onClick={copy}>{state ?? label}</Button>;
}

// Students leave no email, so the tutor passes on every answer themselves.
export function MessageModal({ title, message, forStudent, onClose }) {
  if (!forStudent) {
    return (
      <Modal title={title} onClose={onClose}>
        <p className="text-[14.5px] text-slate-700">{message}</p>
        <div className="mt-5"><Button onClick={onClose}>Done</Button></div>
      </Modal>
    );
  }
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-[14px] text-slate-600">We can&apos;t contact students, so send them this yourself:</p>
      <p className="mt-3 p-4 text-[14.5px] text-slate-800 whitespace-pre-wrap break-words" style={{ background: "var(--desk)", borderRadius: 8 }}>{message}</p>
      <div className="mt-5 flex gap-2.5">
        <CopyButton text={message} label="Copy message" variant="primary" />
        <Button variant="ghost" onClick={onClose}>Done</Button>
      </div>
    </Modal>
  );
}
