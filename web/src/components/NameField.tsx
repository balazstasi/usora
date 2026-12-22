"use client";

import { useState } from "react";
import { useProfile } from "@/hooks/usePeople";
import { NAME_MAX, cleanName } from "@/lib/profile";

/** Asks for a name once, right where the other person is about to see it. Optional, and gone when there is one. */
export function useNameField() {
  const { profile, save } = useProfile();
  const [value, setValue] = useState("");
  const missing = !!profile && !profile.name;
  const name = cleanName(value);
  return {
    problem: missing && name === null ? "Letters only in your name" : null,
    /** Call this before the transaction. */
    submit: async () => {
      if (missing && name) await save({ name });
    },
    field: missing ? <NameInput value={value} onChange={setValue} /> : null,
  };
}

export function NameInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input
      autoFocus={autoFocus}
      autoComplete="name"
      maxLength={NAME_MAX}
      placeholder="Your name, so they know it’s you"
      aria-label="Your name"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="line h-14 w-full rounded-2xl bg-white px-4 text-base font-medium placeholder:text-neutral-500"
      data-testid="name"
    />
  );
}
