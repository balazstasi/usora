"use client";

import { Check } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Agreement, ScheduleRow } from "@/lib/agreements";
import { dateTime, money } from "@/lib/format";

const STAMPS = ["bg-leaf", "bg-bubble", "bg-sun", "bg-sky"];

/** The heart of Usora: a loan is a punch card, and every payment stamps a hole. */
export function PunchCard({ a, rows, now }: { a: Agreement; rows: ScheduleRow[]; now: number }) {
  const [picked, setPicked] = useState<number | null>(null);
  const n = rows.length;
  const cols = n <= 4 ? n : n <= 6 ? 3 : n <= 20 ? 5 : n <= 48 ? 8 : 12;
  const row = picked === null ? null : rows[picked];
  const small = cols > 5;

  return (
    <section className="pop relative rounded-[28px] bg-white" aria-label="Payments">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-1 pt-5">
        <h2 className="truncate text-lg font-bold">{a.note || "Payback"}</h2>
        <span className="chunk shrink-0 text-lg">
          {a.paidCount}/{n}
        </span>
      </div>

      <ol className="grid justify-items-center gap-2.5 px-5 pb-5 pt-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {rows.map((r) => (
          <li key={r.index} className="w-full max-w-[86px]">
            <button
              type="button"
              onClick={() => setPicked(picked === r.index ? null : r.index)}
              aria-label={`Payment ${r.index + 1}, ${money(r.amount)}, ${dateTime(r.due)}, ${r.state}`}
              data-testid={`installment-${r.index}`}
              data-state={r.state}
              className={`relative grid aspect-square w-full place-items-center rounded-full border-ink ${small ? "border-2" : "border-[2.5px]"} ${
                r.state === "late" ? "bg-tomato" : "border-dashed bg-blush"
              }`}
            >
              {!small && <span className="chunk text-xl">{r.index + 1}</span>}
              {r.state === "due" && (
                <motion.span
                  className="absolute inset-0 rounded-full bg-sun/70"
                  animate={{ scale: [0.4, 1], opacity: [1, 0] }}
                  transition={{ repeat: Infinity, duration: 1 }}
                />
              )}
              <AnimatePresence>
                {r.state === "paid" && (
                  <motion.span
                    initial={{ scale: 2.6, rotate: 40, opacity: 0 }}
                    animate={{ scale: 1.04, rotate: (r.index % 3) * 9 - 12, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 22 }}
                    className={`absolute -inset-[3px] grid place-items-center rounded-full border-ink ${small ? "border-2" : "border-[2.5px]"} ${STAMPS[r.index % STAMPS.length]}`}
                  >
                    <Check className="size-1/2" weight="bold" />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </li>
        ))}
      </ol>

      <div className="relative border-t-[2.5px] border-dashed border-ink px-5 py-4">
        <i aria-hidden className="absolute -left-[13px] -top-[13px] size-6 rounded-full border-[2.5px] border-ink bg-sun" />
        <i aria-hidden className="absolute -right-[13px] -top-[13px] size-6 rounded-full border-[2.5px] border-ink bg-sun" />
        <p className="flex items-center justify-between font-semibold" data-testid="progress" aria-live="polite">
          {row ? (
            <>
              <span>{dateTime(row.due, a.interval < 3600 && row.due > now)}</span>
              <span className="chunk text-lg">{money(row.amount)}</span>
            </>
          ) : (
            <>
              <span>Back so far</span>
              <span>
                <b className="chunk text-lg font-normal">{money(a.repaid)}</b> of {money(a.totalRepay)}
              </span>
            </>
          )}
        </p>
      </div>
    </section>
  );
}
