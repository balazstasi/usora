"use client";

import { ArrowDownLeft, ArrowUpRight, Check, Clock, HandCoins, PaperPlaneTilt, Warning, X } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { zeroAddress } from "viem";
import { useUsora } from "@/hooks/useUsora";
import { usoraAbi } from "@/lib/abi";
import { fetchAgreements, schedule, type Agreement } from "@/lib/agreements";
import { USORA_ADDRESS, publicClient } from "@/lib/chain";
import { fit, money, relative, shortAddr } from "@/lib/format";
import { CoinFace, SleepyArt } from "./art";
import { Money, useNow } from "./ui";

type Item = { a: Agreement; role: "lender" | "borrower" };

function useMyAgreements(address?: string) {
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
      const [l, b] = await Promise.all([fetchAgreements(lent), fetchAgreements(borrowed)]);
      const items: Item[] = [...l.map((x) => ({ a: x, role: "lender" as const })), ...b.map((x) => ({ a: x, role: "borrower" as const }))];
      return items.sort((x, y) => Number(y.a.id - x.a.id));
    },
  });
}

export function Home() {
  const me = useUsora();
  const mine = useMyAgreements(me.address);
  const now = useNow();
  const items = mine.data;

  // If something is due on any of my agreements, nudge the keeper.
  useEffect(() => {
    if (now % 15 !== 0) return;
    for (const { a } of items ?? []) {
      if (a.status !== "Active") continue;
      const due = Math.min(a.installments, Math.floor((now - a.acceptedAt) / a.interval));
      if (due > a.paidCount) {
        fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: a.id.toString() }) }).catch(() => {});
      }
    }
  }, [items, now]);

  const open = (role: Item["role"]) =>
    (items ?? []).filter((i) => i.role === role && i.a.status === "Active").reduce((s, { a }) => s + a.totalRepay - a.repaid, 0n);

  return (
    <div className="flex min-h-full flex-col">
      <section className="grid-paper border-b-[2.5px] border-ink bg-bubble px-5 pb-7 pt-5">
        <div className="flex items-center justify-between">
          <span className="chunk text-2xl">usora</span>
          <span className="line rounded-full bg-white px-3 py-1 text-xs font-semibold">Play money</span>
        </div>
        <div className="flex items-center gap-4 pb-6 pt-7">
          <CoinFace className="size-[74px] max-[385px]:hidden shrink-0" mood="wink" />
          <div className="chunk min-w-0 flex-1" style={{ fontSize: fit(me.balances ? money(me.balances.usd) : "", 268, 46) }}>
            {me.balances ? <Money value={me.balances.usd} testId="balance" /> : <span aria-label="Loading balance">$…</span>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Total tone="bg-leaf" label="Coming in" value={open("lender")} icon={<ArrowDownLeft size={20} weight="bold" />} />
          <Total tone="bg-sun" label="You owe" value={open("borrower")} icon={<ArrowUpRight size={20} weight="bold" />} />
        </div>
      </section>

      {items && items.length > 0 ? (
        <ul className="space-y-3.5 px-5 pb-12 pt-6">
          {items.map((i, n) => (
            <motion.li key={`${i.role}${i.a.id}`} initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: Math.min(n, 6) * 0.04 }}>
              <Row {...i} now={now} />
            </motion.li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-8 pb-14 pt-3 text-center">
          {mine.isLoading || !me.address ? (
            <CoinFace className="size-14 animate-bounce" />
          ) : (
            <>
              <SleepyArt className="w-[min(13rem,24vh)]" />
              <p className="chunk text-2xl">Nothing yet</p>
              <p className="mt-1">Tap + to send some.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Total({ tone, label, value, icon }: { tone: string; label: string; value: bigint; icon: ReactNode }) {
  return (
    <div className={`line rounded-[20px] px-4 py-3 ${tone}`}>
      <div className="flex items-center gap-1.5 text-sm font-semibold">
        {icon}
        {label}
      </div>
      <Money value={value} className="chunk mt-1.5 block text-lg" />
    </div>
  );
}

function Row({ a, role, now }: Item & { now: number }) {
  const next = schedule(a, now).find((r) => r.state !== "paid");
  const late = next?.state === "late" && a.status === "Active";
  const other = role === "lender" ? a.borrower : a.lender;
  const lender = role === "lender";
  const look = {
    Open: { bg: "bg-sun", icon: <Clock size={26} weight="fill" />, text: "Waiting for a yes" },
    Active: late
      ? { bg: "bg-tomato", icon: <Warning size={26} weight="fill" />, text: "Late" }
      : {
          bg: lender ? "bg-leaf" : "bg-sky",
          icon: lender ? <HandCoins size={26} weight="fill" /> : <PaperPlaneTilt size={26} weight="fill" />,
          text: next ? `${money(next.amount)} ${next.due > now ? relative(next.due, now) : "now"}` : "",
        },
    Repaid: { bg: "bg-white", icon: <Check size={26} weight="bold" />, text: "Fully repaid" },
    Cancelled: { bg: "bg-neutral-200", icon: <X size={26} weight="bold" />, text: "Cancelled" },
    None: { bg: "bg-white", icon: null, text: "" },
  }[a.status];

  return (
    <Link href={`/a/${a.id}`} className="pop press flex items-center gap-3.5 rounded-[22px] bg-white p-3" data-testid={`agreement-row-${a.id}`}>
      <span className={`line grid size-[54px] shrink-0 place-items-center rounded-2xl ${look.bg}`}>{look.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{a.note || (other === zeroAddress ? "Link" : shortAddr(other))}</span>
        <span className="block truncate text-sm text-neutral-600">{look.text}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="chunk block text-[17px]">{money(lender ? a.totalRepay : a.principal)}</span>
        <span className="mt-1.5 flex justify-end gap-[3px]" role="img" aria-label={`${a.paidCount} of ${a.installments} paid`}>
          {a.installments <= 8 ? (
            Array.from({ length: a.installments }, (_, i) => (
              <span key={i} className={`size-[11px] rounded-full border-2 border-ink ${i < a.paidCount ? "bg-leaf" : "bg-white"}`} />
            ))
          ) : (
            <span className="text-xs font-semibold">
              {a.paidCount}/{a.installments}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
