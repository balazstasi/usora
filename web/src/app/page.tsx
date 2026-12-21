"use client";

import Link from "next/link";
import { useState } from "react";
import { Dashboard } from "@/components/Dashboard";
import { Button, Spinner } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";

export default function Home() {
  const me = useUsora();
  if (!me.ready) {
    return (
      <div className="grid min-h-[50vh] place-items-center text-ink-faint">
        <Spinner />
      </div>
    );
  }
  return me.authenticated ? <Dashboard /> : <Landing />;
}

function Landing() {
  const me = useUsora();
  const [guestBusy, setGuestBusy] = useState(false);

  return (
    <div className="rise">
      <section className="grid gap-10 pt-10 sm:pt-16 lg:grid-cols-[1.25fr_1fr] lg:items-end">
        <div>
          <h1 className="display text-[clamp(2.75rem,7vw,5.25rem)] leading-[0.95] text-ink">
            Lend to people you trust.
            <br />
            <span className="text-forest">Get paid back on schedule.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-soft">
            Send money with a payback plan attached. The other person only receives it by accepting the plan. After
            that, each installment returns to you automatically on its date.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button onClick={() => me.login()} className="px-6 py-3 text-base" data-testid="get-started">
              Get started with email or Google
            </Button>
            <Button
              variant="secondary"
              busy={guestBusy}
              onClick={async () => {
                setGuestBusy(true);
                try {
                  await me.loginAsGuest();
                } finally {
                  setGuestBusy(false);
                }
              }}
              className="px-6 py-3 text-base"
              data-testid="try-guest"
            >
              Try it instantly as a guest
            </Button>
          </div>
          <p className="mt-4 text-sm text-ink-faint">
            No seed phrases, no extensions. Already have a crypto wallet? Choose <em>Sign in</em> to connect it.
          </p>
        </div>

        <ExampleLedger />
      </section>

      <section className="mt-24 grid gap-8 border-t border-rule pt-10 sm:grid-cols-3">
        {[
          ["1", "Set the terms", "How much you send, how much comes back, how many payments and how often."],
          ["2", "Share a link", "They sign in, read the plan in plain words, and accept it to receive the money."],
          ["3", "Get paid back", "Each installment returns to you automatically on its date. Both of you can track every payment."],
        ].map(([n, title, text]) => (
          <div key={n}>
            <div className="display text-4xl text-forest">{n}</div>
            <h3 className="mt-2 font-semibold">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p>
          </div>
        ))}
      </section>

      <section className="mt-16 rounded-2xl bg-paper-deep/70 p-6 text-sm leading-relaxed text-ink-soft sm:p-8">
        <h3 className="font-semibold text-ink">How it works underneath</h3>
        <p className="mt-2 max-w-3xl">
          Every agreement is a smart contract on Base, an Ethereum network with two-second blocks and very low fees. Your money
          stays in the contract until the other person accepts. Accepting authorizes the contract to collect each
          installment on its due date, and no one can change the terms afterwards. This prototype runs on the Base Sepolia
          test network with test dollars. Gas is covered for you.{" "}
          <Link href="/new" className="text-forest underline underline-offset-2">
            Create an agreement
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

function ExampleLedger() {
  const rows = [
    ["Mar 1", "$330.00", "Paid"],
    ["Apr 1", "$330.00", "Paid"],
    ["May 1", "$330.00", "Upcoming"],
  ];
  return (
    <div className="relative rounded-2xl bg-card p-6 ring-1 ring-rule shadow-[0_30px_60px_-30px_rgba(27,26,23,0.25)] lg:rotate-[0.6deg]">
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">Agreement #12</span>
        <span className="rounded-full bg-forest-soft px-2.5 py-0.5 text-xs font-medium text-forest">Active</span>
      </div>
      <div className="mt-5 display text-4xl">$900 → $990</div>
      <div className="mt-1 text-sm text-ink-soft">“Moving deposit.” 3 payments, monthly</div>
      <div className="mt-6 space-y-3 text-sm">
        {rows.map(([d, a, s]) => (
          <div key={d} className="flex items-baseline">
            <span className="num w-14 text-ink-soft">{d}</span>
            <span className="leader" />
            <span className="num font-medium">{a}</span>
            <span className={`ml-3 w-20 text-right text-xs ${s === "Paid" ? "text-forest" : "text-ink-faint"}`}>{s}</span>
          </div>
        ))}
      </div>
      <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-paper-deep">
        <div className="h-full w-2/3 rounded-full bg-forest" />
      </div>
    </div>
  );
}
