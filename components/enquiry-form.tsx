"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Send, X } from "lucide-react";

type Status = "idle" | "sending" | "sent" | "error";
const requestTimeoutMs = 35000;
const retryStorageKey = "matrix-enquiry-retries";

async function submissionKey(formData: FormData, memory: Map<string, string>) {
  const values = JSON.stringify([...formData.entries()]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(values));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const stored: Record<string, string> = JSON.parse(sessionStorage.getItem(retryStorageKey) || "{}");
    const id = memory.get(fingerprint) || stored[fingerprint] || crypto.randomUUID();
    sessionStorage.setItem(retryStorageKey, JSON.stringify({ ...stored, [fingerprint]: id }));
    memory.set(fingerprint, id);
    return { fingerprint, id };
  } catch {
    throw new Error("We could not safely submit your enquiry. Please enable browser session storage and try again.");
  }
}

export function EnquiryForm() {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const pending = useRef(false);
  const retryIds = useRef(new Map<string, string>());

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    const focused = document.activeElement;
    returnFocusRef.current = focused instanceof HTMLElement && event.currentTarget.contains(focused) ? focused : submitRef.current;
    const formData = new FormData(event.currentTarget);
    setStatus("sending");
    setMessage("");
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let outcome: "sent" | "error" = "error";
    try {
      const { fingerprint, id } = await submissionKey(formData, retryIds.current);
      formData.set("submissionId", id);
      timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
      const response = await fetch("/api/enquiry", { method: "POST", body: formData, signal: controller.signal });
      const data = await response.json().catch((error: unknown) => { if (controller.signal.aborted) throw error; return {}; }) as { ok?: boolean; message?: string };
      if (!response.ok || data.ok !== true) throw new Error(data.message || "Unable to send enquiry.");
      retryIds.current.delete(fingerprint);
      try { const stored = JSON.parse(sessionStorage.getItem(retryStorageKey) || "{}"); delete stored[fingerprint]; sessionStorage.setItem(retryStorageKey, JSON.stringify(stored)); } catch { /* No stored retry state to clear. */ }
      formRef.current?.reset();
      outcome = "sent";
    } catch (error) {
      setMessage(controller.signal.aborted ? "The request timed out, so we could not confirm your submission. Please retry or contact us directly." : error instanceof TypeError ? "We could not connect. Please check your connection and try again." : error instanceof Error ? error.message : "Unable to send enquiry right now.");
    } finally {
      if (timeout) clearTimeout(timeout);
      pending.current = false;
      setStatus(outcome);
    }
  }

  return (
    <>
    <form ref={formRef} id="project-enquiry" onSubmit={submit} className="border border-charcoal/10 bg-white p-6 shadow-[0_30px_90px_rgba(71,74,44,.08)] sm:p-8">
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-bronze">Project enquiry</p>
        <h2 className="mt-3 text-3xl font-semibold text-charcoal">Tell us what you want to build.</h2>
      </div>
      <div className="mt-8 grid gap-5 sm:grid-cols-2">
        <Field name="name" label="Name" required />
        <Field name="email" label="Email" type="email" required />
        <Field name="phone" label="Phone" />
        <Field name="projectType" label="Project type" placeholder="Commercial, Residential..." />
      </div>
      <label className="mt-5 block">
        <span className="text-sm font-semibold text-charcoal">Project brief</span>
        <textarea name="message" required rows={5} className="mt-2 w-full rounded-sm border border-charcoal/55 bg-warm px-4 py-3 text-base outline-none ring-bronze transition focus:ring-4" placeholder="Tell us about the site, location, timeline and scope." />
      </label>
      <input type="text" name="company" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      <button ref={submitRef} type="submit" disabled={status === "sending"} className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-sm bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto">
        {status === "sending" ? "Sending..." : "Send enquiry"} <Send className="h-4 w-4" />
      </button>
      {status === "error" && message ? <p className="mt-4 text-sm font-medium text-red-700" role="alert">{message}</p> : null}
    </form>
    {status === "sent" && <EnquirySuccess onClose={() => { setStatus("idle"); requestAnimationFrame(() => (returnFocusRef.current?.isConnected ? returnFocusRef.current : submitRef.current)?.focus()); }} />}
    </>
  );
}

function EnquirySuccess({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const bodyOverflow = document.body.style.overflow;
    const rootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    dialog.showModal();
    doneRef.current?.focus();
    return () => {
      document.body.style.overflow = bodyOverflow;
      document.documentElement.style.overflow = rootOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog ref={dialogRef} onClose={onClose} onKeyDown={(event) => {
      if (event.key !== "Tab") return;
      if (event.shiftKey && document.activeElement === closeRef.current) { event.preventDefault(); doneRef.current?.focus(); }
      else if (!event.shiftKey && document.activeElement === doneRef.current) { event.preventDefault(); closeRef.current?.focus(); }
    }} aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} className="enquiry-success fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[420px] overflow-y-auto rounded-sm border border-accent bg-warm px-7 pb-8 pt-10 text-center text-charcoal shadow-2xl sm:px-10">
      <button ref={closeRef} type="button" onClick={() => dialogRef.current?.close()} aria-label="Close success message" className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-sm text-charcoal transition hover:bg-surface">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="enquiry-success-icon relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-gold text-brand-dark" aria-hidden="true">
        <svg viewBox="0 0 96 96" className="h-24 w-24" fill="none">
          <circle cx="48" cy="48" r="44" stroke="var(--surface)" strokeWidth="2" />
          <path className="enquiry-success-check" d="m29 49 13 13 26-29" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength="100" />
        </svg>
        <div className="enquiry-success-orbit">
          <svg viewBox="0 0 96 96" className="h-full w-full" fill="none">
            <path d="M 48 4 A 44 44 0 0 1 92 48" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <circle className="enquiry-success-dot" cx="92" cy="48" r="3" fill="var(--primary)" />
          </svg>
        </div>
      </div>
      <h2 id={titleId} className="mt-6 text-2xl font-semibold leading-tight">Enquiry Submitted Successfully!</h2>
      <p id={descriptionId} className="mt-4 text-base leading-7 text-charcoal/85">Thank you for reaching out to Matrix Intertech. Our team will get in touch with you shortly.</p>
      <button ref={doneRef} type="button" onClick={() => dialogRef.current?.close()} className="mt-7 inline-flex min-h-11 w-full items-center justify-center rounded-sm bg-primary px-6 py-3 text-sm font-semibold text-white transition hover:bg-primary-hover">Done</button>
    </dialog>
  );
}

function Field({ name, label, type = "text", placeholder, required = false }: { name: string; label: string; type?: string; placeholder?: string; required?: boolean }) {
  return <label className="block"><span className="text-sm font-semibold text-charcoal">{label}</span><input name={name} type={type} required={required} placeholder={placeholder} className="mt-2 w-full rounded-sm border border-charcoal/55 bg-warm px-4 py-3 text-base outline-none ring-bronze transition focus:ring-4" /></label>;
}




