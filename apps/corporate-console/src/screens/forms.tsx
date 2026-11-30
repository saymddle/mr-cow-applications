import { useId, type ReactNode, type SelectHTMLAttributes } from "react";
import { TogivaApiError } from "@mrcow/api-client";

/** A labelled native select styled like the shared Field. */
export function Select({ label, hint, children, ...rest }: { label: string; hint?: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="ui-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...rest}>{children}</select>
      {hint ? <p id={`${id}-hint`} className="ui-field__hint">{hint}</p> : null}
    </div>
  );
}

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export const asApiError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));

/** Validation details from TOGIVA, flattened to one line for a form. */
export function errorText(e: TogivaApiError): string {
  const issues = Array.isArray(e.details) ? (e.details as { message?: string; path?: unknown[] }[]) : [];
  if (e.code === "validation_failed" && issues.length) return issues.map((i) => [i.path?.join("."), i.message].filter(Boolean).join(": ")).join("; ");
  if (e.code === "forbidden") return "Your role can't make this change.";
  return e.message;
}

/** Dollars typed by a person to minor units ("5.5" -> 550). Empty -> null. */
export function toMinor(v: string): number | null {
  const t = v.trim().replace(/^\$/, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}
export const fromMinor = (m: number | null) => (m === null ? "" : (m / 100).toFixed(m % 100 === 0 ? 0 : 2));
export const money = (minor: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: minor % 100 === 0 ? 0 : 2 }).format(minor / 100);

/** ISO timestamp <-> value for <input type="date"> (dates are taken as the start of that day, local time). */
export const toDateInput = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA") : "");
export const fromDateInput = (v: string) => (v ? new Date(`${v}T00:00:00`).toISOString() : null);
