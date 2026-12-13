"use client";

import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { XIcon } from "@phosphor-icons/react";
import { useAction } from "@/lib/api";

const TONES = {
  info: "border-line bg-surface",
  good: "border-accent bg-accent-soft",
  warn: "border-warn bg-warn-soft text-warn",
  bad: "border-bad bg-bad-soft text-bad",
};

export function Notice({ tone = "info", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`rounded-[10px] border px-4 py-3 text-sm ${TONES[tone]}`}>
      {children}
    </div>
  );
}

export function Badge({ tone = "info", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-[10px] border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="grid gap-3">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-16 animate-pulse rounded-2xl bg-line/60" />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-field p-6 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="muted mt-2">{children}</div>}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="muted font-normal">{hint}</span>}
    </label>
  );
}

export function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked?: boolean }) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-(--accent)" />
      {label}
    </label>
  );
}

export type Values = Record<string, string>;

type FormProps = {
  onSubmit: (values: Values, data: FormData) => Promise<unknown>;
  submit: string;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  onChange?: (values: Values) => void;
};

/** Uncontrolled form: typed values stay put when the server rejects them. */
export function Form({ onSubmit, submit, children, className = "grid gap-4", resetOnSuccess, onChange }: FormProps) {
  const { busy, error, run } = useAction();
  const read = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Values;

  function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      await onSubmit(read(form), new FormData(form));
      if (resetOnSuccess) form.reset();
    });
  }

  return (
    <form className={className} onSubmit={handle} onChange={(event) => onChange?.(read(event.currentTarget))}>
      {children}
      {error && <Notice tone="bad">{error}</Notice>}
      <button className="btn btn-primary justify-self-start" disabled={busy}>
        {busy ? "Working..." : submit}
      </button>
    </form>
  );
}

type ActionProps = { action: () => Promise<unknown>; children: ReactNode; className?: string; label?: string };

export function ActionButton({ action, children, className = "btn btn-quiet btn-sm", label }: ActionProps) {
  const { busy, error, run } = useAction();
  return (
    <span className="inline-grid justify-items-start gap-1 justify-self-start">
      <button type="button" className={className} disabled={busy} aria-label={label} onClick={() => void run(action)}>
        {children}
      </button>
      {error && (
        <span role="alert" className="max-w-64 text-xs text-bad">
          {error}
        </span>
      )}
    </span>
  );
}

/** Native dialog: Escape closes it and the browser returns focus to the opener. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={heading}
      className="m-auto w-[min(32rem,92vw)] rounded-2xl border border-line bg-surface p-5 text-ink backdrop:bg-ink/50"
    >
      {open && (
        <div className="grid gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id={heading}>{title}</h2>
            <button type="button" className="btn btn-quiet btn-sm" onClick={onClose} aria-label="Close">
              <XIcon aria-hidden />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

type ConfirmProps = {
  label: string;
  title: string;
  summary: ReactNode;
  action: () => Promise<unknown>;
  className?: string;
};

export function Confirm({ label, title, summary, action, className = "btn btn-danger btn-sm" }: ConfirmProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <div className="text-sm">{summary}</div>
        <div className="flex flex-wrap gap-2">
          <ActionButton
            className="btn btn-danger"
            action={async () => {
              await action();
              setOpen(false);
            }}
          >
            {label}
          </ActionButton>
          <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </Dialog>
    </>
  );
}

export function CopyButton({ text, label = "Copy link" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <ActionButton
      action={async () => {
        await navigator.clipboard.writeText(text.startsWith("/") ? window.location.origin + text : text);
        setCopied(true);
      }}
    >
      {copied ? "Copied" : label}
    </ActionButton>
  );
}
