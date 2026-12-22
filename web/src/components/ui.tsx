"use client";

import { ArrowLeft, WarningCircle } from "@phosphor-icons/react";
import { animate, motion } from "motion/react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { money } from "@/lib/format";
import { CoinFace, SendArt } from "./art";

const TONES = {
  sun: "bg-sun",
  bubble: "bg-bubble",
  tomato: "bg-tomato",
  leaf: "bg-leaf",
  sky: "bg-sky",
  grape: "bg-grape text-white",
  white: "bg-white",
} as const;
export type Tone = keyof typeof TONES;

export function Button({
  tone = "sun",
  busy,
  icon,
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; busy?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={`pop press flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-[20px] px-5 text-lg font-bold disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-500 ${TONES[tone]} ${className}`}
    >
      {busy ? <CoinFace className="size-8 animate-bounce" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ label, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`line grid size-12 shrink-0 place-items-center rounded-full bg-white ${className}`}>
      {children}
    </button>
  );
}

export function TopBar({ onBack, children }: { onBack?: () => void; children?: ReactNode }) {
  const cls = "line grid size-12 shrink-0 place-items-center rounded-full bg-white";
  return (
    <div className="flex h-[76px] shrink-0 items-center gap-3 px-5">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label="Back" className={cls}>
          <ArrowLeft size={22} weight="bold" />
        </button>
      ) : (
        <Link href="/" aria-label="Home" className={cls}>
          <ArrowLeft size={22} weight="bold" />
        </Link>
      )}
      <div className="flex flex-1 items-center justify-end gap-2">{children}</div>
    </div>
  );
}

export function useNow(tickMs = 1000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}

/** Money that rolls to its new value. */
export function Money({ value, testId, className = "" }: { value: bigint; testId?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || from.current === value) return;
    const ctl = animate(Number(from.current), Number(value), {
      duration: 0.7,
      ease: "easeOut",
      onUpdate: (v) => (el.textContent = money(BigInt(Math.round(v)))),
      onComplete: () => (el.textContent = money(value)),
    });
    from.current = value;
    return () => {
      ctl.stop();
      el.textContent = money(value);
    };
  }, [value]);
  // Rendered once; the effect above owns the text afterwards.
  const [initial] = useState(() => money(value));
  return (
    <span ref={ref} data-testid={testId} className={className}>
      {initial}
    </span>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <motion.p initial={{ x: -10 }} animate={{ x: 0 }} role="alert" className="line flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-medium">
      <WarningCircle size={22} weight="fill" className="shrink-0 text-tomato" />
      {children}
    </motion.p>
  );
}

export function Message({ art, title, text }: { art: ReactNode; title: string; text: string }) {
  return (
    <div className="grid-paper flex min-h-full flex-col bg-blush">
      <TopBar />
      <div className="flex flex-1 flex-col items-center justify-center px-8 pb-24 text-center">
        {art}
        <h1 className="chunk mt-4 text-3xl">{title}</h1>
        <p className="mt-2 text-lg">{text}</p>
      </div>
    </div>
  );
}

/** One line of an agreement. */
export function Term({ tone, icon, children }: { tone: string; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5">
      <span className={`line grid size-11 shrink-0 place-items-center rounded-xl ${tone}`}>{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

export function Loading() {
  return (
    <div className="grid flex-1 place-items-center bg-sun" role="status" aria-label="Loading">
      <CoinFace className="size-20 animate-bounce" />
    </div>
  );
}

/** Covers the app while a transaction runs. */
export function Working({ steps, current }: { steps: string[]; current: number }) {
  return createPortal(
    <motion.div
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-sky px-8 text-center"
      role="status"
    >
      <SendArt className="w-64" />
      <p className="chunk mt-6 text-3xl">{steps[Math.min(current, steps.length - 1)]}</p>
      <div className="mt-7 flex gap-2.5">
        {steps.map((s, i) => (
          <motion.span key={s} animate={{ width: i === current ? 44 : 16 }} className={`line h-4 rounded-full ${i <= current ? "bg-sun" : "bg-white"}`} />
        ))}
      </div>
    </motion.div>,
    document.getElementById("shell")!,
  );
}

const BITS = ["#ffc567", "#fb7da8", "#fd5a46", "#552cb7", "#00995e", "#058cd7"];

export function Confetti() {
  const [bits] = useState(() =>
    Array.from({ length: 36 }, (_, i) => ({
      x: Math.random() * 400 - 200,
      y: 260 + Math.random() * 420,
      r: Math.random() * 720 - 360,
      d: Math.random() * 0.25,
      c: BITS[i % BITS.length],
      round: i % 3 === 0,
    })),
  );
  return createPortal(
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-20 h-full overflow-hidden motion-reduce:hidden">
      {bits.map((b, i) => (
        <motion.span
          key={i}
          initial={{ x: 0, y: 120, rotate: 0, scale: 0 }}
          animate={{ x: b.x, y: [120, 20, b.y + 300], rotate: b.r, scale: 1 }}
          transition={{ duration: 2.2, delay: b.d, ease: "easeOut" }}
          className={`absolute left-1/2 top-0 h-4 w-3 border-2 border-ink ${b.round ? "rounded-full" : ""}`}
          style={{ background: b.c }}
        />
      ))}
    </div>,
    document.getElementById("shell")!,
  );
}
