"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { usoraAbi } from "@/lib/abi";
import { USORA_ADDRESS, publicClient } from "@/lib/chain";
import { fetchAgreements, schedule, type Agreement } from "@/lib/agreements";
import { errorMessage, intervalLabel, money, relative, shortAddr } from "@/lib/format";
import { useUsora } from "@/hooks/useUsora";
import { Button, Card, ErrorNote, Eyebrow, Pill, useNow } from "./ui";

export function useMyAgreements(address?: string) {
  return useQuery({
    queryKey: ["mine", address],
    enabled: !!address,
    refetchInterval: 5_000,
    queryFn: async () => {
      const a = address as `0x${string}`;
      const [lent, borrowed] = await Promise.all([
        publicClient.readContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "lentBy", args: [a] }),
        publicClient.readContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "borrowedBy", args: [a] }),
      ]);
      const [l, b] = await Promise.all([fetchAgreements([...lent].reverse()), fetchAgreements([...borrowed].reverse())]);
      return { lent: l, borrowed: b };
    },
  });
}

export function Dashboard() {
  const me = useUsora();
  const mine = useMyAgreements(me.address);
  const now = useNow(1000);
  const [topping, setTopping] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // If something is due on any of my agreements, nudge the keeper.
  useEffect(() => {
    const all = [...(mine.data?.lent ?? []), ...(mine.data?.borrowed ?? [])];
    for (const a of all) {
      if (a.status !== "Active") continue;
      const dueCount = Math.min(a.installments, Math.floor((now - a.acceptedAt) / a.interval));
      if (dueCount > a.paidCount && now % 15 === 0) {
        fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: a.id.toString() }) }).catch(() => {});
      }
    }
  }, [mine.data, now]);

  const owedToMe = (mine.data?.lent ?? [])
    .filter((a) => a.status === "Active")
    .reduce((s, a) => s + (a.totalRepay - a.repaid), 0n);
  const iOwe = (mine.data?.borrowed ?? [])
    .filter((a) => a.status === "Active")
    .reduce((s, a) => s + (a.totalRepay - a.repaid), 0n);

  return (
    <div className="rise space-y-10 pt-6">
      <section className="grid gap-4 sm:grid-cols-[1.4fr_1fr_1fr]">
        <Card className="p-6">
          <Eyebrow>Your balance</Eyebrow>
          <div className="mt-2 display num text-5xl" data-testid="balance">
            {me.balances ? money(me.balances.usd) : "…"}
          </div>
          <div className="mt-1 text-sm text-ink-soft">test dollars on Base Sepolia</div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/new">
              <Button data-testid="new-agreement">Send money with a payback plan</Button>
            </Link>
            <Button
              variant="secondary"
              busy={topping}
              onClick={async () => {
                setErr(null);
                setTopping(true);
                try {
                  const r = await me.drip({ force: true });
                  if (r?.note) setErr(r.note);
                } catch (e) {
                  setErr(errorMessage(e));
                } finally {
                  setTopping(false);
                }
              }}
              data-testid="add-test-money"
            >
              Add $1,000 test money
            </Button>
          </div>
          <div className="mt-3">
            <ErrorNote>{err}</ErrorNote>
          </div>
        </Card>
        <Card className="p-6">
          <Eyebrow>Coming back to you</Eyebrow>
          <div className="mt-2 display num text-4xl text-forest">{money(owedToMe)}</div>
          <div className="mt-1 text-sm text-ink-soft">still to be repaid</div>
        </Card>
        <Card className="p-6">
          <Eyebrow>You owe</Eyebrow>
          <div className="mt-2 display num text-4xl">{money(iOwe)}</div>
          <div className="mt-1 text-sm text-ink-soft">across active plans</div>
        </Card>
      </section>

      <AgreementList
        title="Money you sent"
        empty="Nothing yet. Send money with a payback plan and it will show up here."
        items={mine.data?.lent}
        loading={mine.isLoading}
        role="lender"
        now={now}
      />
      <AgreementList
        title="Money you received"
        empty="When someone sends you money through Usora, open their link to accept it. It will show up here."
        items={mine.data?.borrowed}
        loading={mine.isLoading}
        role="borrower"
        now={now}
      />
    </div>
  );
}

function AgreementList({
  title,
  empty,
  items,
  loading,
  role,
  now,
}: {
  title: string;
  empty: string;
  items?: Agreement[];
  loading: boolean;
  role: "lender" | "borrower";
  now: number;
}) {
  return (
    <section>
      <h2 className="display text-3xl">{title}</h2>
      <div className="mt-4 divide-y divide-rule overflow-hidden rounded-2xl bg-card ring-1 ring-rule/80">
        {loading && <div className="p-6 text-sm text-ink-faint">Loading…</div>}
        {!loading && (!items || items.length === 0) && <div className="p-6 text-sm text-ink-soft">{empty}</div>}
        {items?.map((a) => <AgreementRow key={a.id.toString()} a={a} role={role} now={now} />)}
      </div>
    </section>
  );
}

export function statusPill(a: Agreement, now: number) {
  if (a.status === "Open") return <Pill tone="amber">Waiting for acceptance</Pill>;
  if (a.status === "Repaid") return <Pill tone="green">Fully repaid</Pill>;
  if (a.status === "Cancelled") return <Pill>Cancelled</Pill>;
  const late = schedule(a, now).some((r) => r.state === "late");
  return late ? <Pill tone="red">Payment late</Pill> : <Pill tone="green">Active</Pill>;
}

function AgreementRow({ a, role, now }: { a: Agreement; role: "lender" | "borrower"; now: number }) {
  const next = schedule(a, now).find((r) => r.state !== "paid");
  const counterparty = role === "lender" ? a.borrower : a.lender;
  const pct = Math.round((a.paidCount / a.installments) * 100);
  return (
    <Link
      href={`/a/${a.id}`}
      className="grid gap-3 p-5 transition-colors hover:bg-paper/60 sm:grid-cols-[1fr_auto] sm:items-center"
      data-testid={`agreement-row-${a.id}`}
    >
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium num">
            {money(a.principal)} → {money(a.totalRepay)}
          </span>
          {statusPill(a, now)}
        </div>
        <div className="mt-1 text-sm text-ink-soft">
          {a.note ? `“${a.note}” · ` : ""}
          {a.installments} payment{a.installments > 1 ? "s" : ""}, {intervalLabel(a.interval)} ·{" "}
          {role === "lender" ? "to" : "from"}{" "}
          {counterparty === "0x0000000000000000000000000000000000000000" ? "whoever accepts your link" : shortAddr(counterparty)}
        </div>
      </div>
      <div className="text-sm sm:text-right">
        {a.status === "Active" && next && (
          <div className="num">
            Next {money(next.amount)} <span className="text-ink-soft">{relative(next.due, now)}</span>
          </div>
        )}
        <div className="mt-2 flex items-center gap-2 sm:justify-end">
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-paper-deep">
            <div className="h-full rounded-full bg-forest transition-all" style={{ width: `${pct}%` }} />
          </div>
          <span className="num text-xs text-ink-soft">
            {a.paidCount}/{a.installments}
          </span>
        </div>
      </div>
    </Link>
  );
}
