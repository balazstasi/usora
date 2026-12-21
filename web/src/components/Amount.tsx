"use client";

import { Backspace } from "@phosphor-icons/react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { fit } from "@/lib/format";

/** Digits with at most one dot and two decimals. */
export function cleanAmount(raw: string) {
  const [whole, ...rest] = raw.replace(/[^\d.]/g, "").split(".");
  const int = whole.replace(/^0+(?=\d)/, "").slice(0, 7);
  return rest.length ? `${int || "0"}.${rest.join("").slice(0, 2)}` : int;
}

export function Keypad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
        <motion.button
          key={k}
          type="button"
          tabIndex={-1}
          whileTap={{ scale: 0.88, backgroundColor: "#fff" }}
          aria-label={k === "del" ? "Delete" : k}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onChange(k === "del" ? value.slice(0, -1) : cleanAmount(value + k))}
          className="chunk grid h-[58px] place-items-center rounded-2xl text-[1.7rem]"
        >
          {k === "del" ? <Backspace size={30} weight="fill" /> : k}
        </motion.button>
      ))}
    </div>
  );
}

export function AmountField({
  value,
  onChange,
  onEnter,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  onEnter: () => void;
  hint?: ReactNode;
}) {
  return (
    <div className="flex min-h-28 flex-1 flex-col items-center justify-center">
      <label className="chunk flex max-w-full items-center justify-center" style={{ fontSize: fit(`$${value}0`, 330, 76) }}>
        <span>$</span>
        {/* The hidden copy gives the field the exact width of its text. */}
        <span className="relative">
          <span aria-hidden className="invisible px-[0.1em]">
            {value || "0"}
          </span>
          <input
            autoFocus
            inputMode="none"
            placeholder="0"
            aria-label="Amount in dollars"
            value={value}
            onChange={(e) => onChange(cleanAmount(e.target.value))}
            onKeyDown={(e) => e.key === "Enter" && onEnter()}
            style={{ boxShadow: "none" }}
            className="absolute inset-0 w-full bg-transparent px-[0.06em] !outline-none placeholder:text-black/35"
            data-testid="amount"
          />
        </span>
      </label>
      <p className="mt-2 h-6 font-semibold" role="status">
        {hint}
      </p>
    </div>
  );
}
