"use client";

import Link from "next/link";
import { useState } from "react";
import { useUsora } from "@/hooks/useUsora";
import { money, shortAddr } from "@/lib/format";
import { explorer } from "@/lib/chain";

export function Header() {
  const me = useUsora();
  const [open, setOpen] = useState(false);

  return (
    <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 pt-6 sm:px-8">
      <Link href="/" className="display text-[28px] leading-none text-ink" aria-label="Usora home">
        usora<span className="text-forest">.</span>
      </Link>

      {me.ready && me.authenticated ? (
        <div className="relative">
          <button
            onClick={() => setOpen((o) => !o)}
            className="flex items-center gap-3 rounded-full bg-card py-1.5 pl-4 pr-1.5 ring-1 ring-rule hover:ring-ink-faint"
            aria-expanded={open}
            data-testid="account-chip"
          >
            <span className="num text-sm font-medium" data-testid="header-balance">
              {me.balances ? money(me.balances.usd) : "…"}
            </span>
            <span className="grid size-7 place-items-center rounded-full bg-forest text-xs font-semibold uppercase text-forest-ink">
              {(me.displayName ?? me.address ?? "?").replace(/^0x/, "").slice(0, 1)}
            </span>
          </button>
          {open && (
            <div className="rise absolute right-0 z-20 mt-2 w-72 rounded-2xl bg-card p-4 text-sm shadow-[0_12px_40px_-12px_rgba(27,26,23,0.25)] ring-1 ring-rule">
              <div className="font-medium">{me.displayName ?? "Your wallet"}</div>
              {me.address && (
                <a
                  href={explorer.address(me.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 block font-mono text-xs text-ink-soft underline decoration-rule underline-offset-2"
                >
                  {shortAddr(me.address)} · {me.isEmbedded ? "Usora wallet" : "your own wallet"}
                </a>
              )}
              <div className="mt-4 flex flex-col gap-1">
                <Link href="/" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1.5 hover:bg-paper-deep">
                  Overview
                </Link>
                <Link href="/new" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1.5 hover:bg-paper-deep">
                  New agreement
                </Link>
                <button
                  onClick={() => {
                    setOpen(false);
                    me.logout();
                  }}
                  className="rounded-lg px-2 py-1.5 text-left text-ink-soft hover:bg-paper-deep"
                >
                  Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          onClick={() => me.login()}
          disabled={!me.ready}
          className="rounded-full px-4 py-2 text-sm font-medium text-ink-soft ring-1 ring-rule hover:text-ink hover:ring-ink-faint"
        >
          Sign in
        </button>
      )}
    </header>
  );
}
