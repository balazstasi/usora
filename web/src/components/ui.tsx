"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  variant = "primary",
  busy,
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: "bg-forest text-forest-ink hover:bg-[#173d2e] disabled:bg-ink-faint",
    secondary: "bg-card text-ink ring-1 ring-rule hover:ring-ink-faint disabled:text-ink-faint",
    ghost: "text-ink-soft hover:text-ink hover:bg-paper-deep",
    danger: "bg-card text-brick ring-1 ring-brick/30 hover:bg-brick-soft",
  };
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-card ring-1 ring-rule/80 ${className}`}>{children}</div>;
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint ${className}`}>{children}</div>;
}

export function Pill({ tone = "neutral", children }: { tone?: "neutral" | "green" | "amber" | "red"; children: ReactNode }) {
  const t = {
    neutral: "bg-paper-deep text-ink-soft",
    green: "bg-forest-soft text-forest",
    amber: "bg-amber-soft text-amber",
    red: "bg-brick-soft text-brick",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${t}`}>{children}</span>;
}

export function useNow(tickMs = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? "Copied" : label}
    </Button>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl bg-brick-soft px-4 py-3 text-sm text-brick">
      {children}
    </p>
  );
}

export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="space-y-2 text-sm">
      {steps.map((s, i) => (
        <li key={s} className={`flex items-center gap-3 ${i > current ? "text-ink-faint" : "text-ink"}`}>
          <span
            className={`grid size-5 place-items-center rounded-full text-[11px] ${
              i < current ? "bg-forest text-forest-ink" : i === current ? "ring-1 ring-forest text-forest" : "ring-1 ring-rule"
            }`}
          >
            {i < current ? "✓" : i === current ? <Spinner className="size-3 border" /> : i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}
