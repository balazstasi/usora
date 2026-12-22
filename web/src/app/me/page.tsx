"use client";

import { ArrowSquareOut, Check, Copy, Export, PlugsConnected, Plus, SignOut, Star, Wallet } from "@phosphor-icons/react";
import { useConnectWallet } from "@privy-io/react-auth";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CoinFace } from "@/components/art";
import { Onboarding } from "@/components/Onboarding";
import { QrCard } from "@/components/ShareLink";
import { Button, ErrorNote, Loading, Money } from "@/components/ui";
import { pickWallet, useUsora } from "@/hooks/useUsora";
import { fetchRecord } from "@/lib/agreements";
import { REAL_MONEY, TOKEN, chain, explorer } from "@/lib/chain";
import { errorMessage, shortAddr } from "@/lib/format";

export default function Me() {
  const me = useUsora();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Only a wallet you just chose to connect becomes the active one.
  const { connectWallet } = useConnectWallet({ onSuccess: ({ wallet }) => pickWallet(wallet.address) });
  const record = useQuery({ queryKey: ["record", me.address], enabled: !!me.address, queryFn: () => fetchRecord(me.address!) }).data;
  const paid = record ? record.onTime + record.late : 0;

  if (!me.ready) return <Loading />;
  if (!me.authenticated) return <Onboarding />;

  return (
    <div className="flex min-h-full flex-col">
      <section className="grid-paper flex flex-col items-center border-b-[2.5px] border-ink bg-sky px-6 pb-8 pt-10 text-center">
        <CoinFace className="size-32" mood="cool" />
        <h1 className="mt-4 max-w-full truncate text-xl font-bold">{me.displayName ?? "Your wallet"}</h1>
        <div className="chunk mt-1 text-3xl">{me.balances && <Money key={me.address} value={me.balances.usd} />}</div>
        {record && paid > 0 && (
          <p className="mt-2 flex items-center gap-1.5 font-semibold" data-testid="my-record">
            <Star size={20} weight="fill" /> {record.onTime} of {paid} payments on time
          </p>
        )}
      </section>
      <div className="flex-1 space-y-3.5 px-5 pb-12 pt-6">
        {me.disconnected && (
          <div className="pop space-y-3 rounded-[22px] bg-tomato p-4" data-testid="disconnected">
            <p className="font-semibold">Usora can’t reach {shortAddr(me.address)}. Open that wallet and connect it again.</p>
            <Button tone="white" icon={<PlugsConnected size={24} weight="fill" />} onClick={() => connectWallet()}>
              Connect wallet
            </Button>
          </div>
        )}
        {REAL_MONEY ? (
          <Button tone="sun" icon={<Plus size={24} weight="bold" />} onClick={() => setAdding(!adding)} aria-expanded={adding}>
            Add money
          </Button>
        ) : (
          <Button
            tone="sun"
            busy={busy}
            icon={<Plus size={24} weight="bold" />}
            onClick={async () => {
              setNote(null);
              setBusy(true);
              try {
                const r = await me.drip({ force: true });
                if (r?.note) setNote(r.note);
              } catch (e) {
                setNote(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
            data-testid="add-test-money"
          >
            Get $1,000 play money
          </Button>
        )}
        {adding && me.address && (
          <div className="pb-2 text-center">
            <QrCard value={me.address} title="Scan your address" />
            <p className="mt-4 font-semibold">
              Send {TOKEN.symbol} on {chain.name} here. Anything else could get lost.
            </p>
          </div>
        )}
        <ErrorNote>{note}</ErrorNote>
        {me.address && (
          <Link href="/out" className="pop press flex min-h-[58px] items-center justify-center gap-2.5 rounded-[20px] bg-white text-lg font-bold">
            <Export size={24} weight="fill" /> Move money out
          </Link>
        )}
        {me.address && (
          <div role="group" aria-label="Pay with" className="line divide-y-[2.5px] divide-ink overflow-hidden rounded-[22px]">
            {me.wallets.map((w) => {
              const on = w.address.toLowerCase() === me.address!.toLowerCase();
              return (
                <button
                  key={w.address}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickWallet(w.address)}
                  className={`flex h-[60px] w-full items-center gap-3.5 px-5 text-left font-semibold ${on ? "bg-sun" : ""}`}
                  data-testid={`wallet-${w.address.toLowerCase()}`}
                >
                  <Wallet size={24} weight={on ? "fill" : "bold"} />
                  <span className="flex-1 truncate">{w.walletClientType === "privy" ? "Usora wallet" : w.meta.name}</span>
                  <span className="text-sm">{shortAddr(w.address)}</span>
                  {on && <Check size={20} weight="bold" />}
                </button>
              );
            })}
            <Item icon={<PlugsConnected size={24} weight="bold" />} onClick={() => connectWallet()} testId="connect-own">
              Use my own wallet
            </Item>
          </div>
        )}
        {me.address && (
          <div className="line divide-y-[2.5px] divide-ink overflow-hidden rounded-[22px]">
            <Item
              icon={copied ? <Check size={24} weight="bold" /> : <Copy size={24} weight="bold" />}
              onClick={async () => {
                await navigator.clipboard.writeText(me.address!);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : shortAddr(me.address)}
            </Item>
            <a href={explorer.address(me.address)} target="_blank" rel="noreferrer" className="flex h-[60px] items-center gap-3.5 px-5 font-semibold">
              <ArrowSquareOut size={24} weight="bold" />
              See it on Base
            </a>
            <Item icon={<SignOut size={24} weight="bold" />} onClick={() => me.logout()}>
              Sign out
            </Item>
          </div>
        )}
      </div>
    </div>
  );
}

function Item({ icon, onClick, children, testId }: { icon: ReactNode; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="flex h-[60px] w-full items-center gap-3.5 px-5 text-left font-semibold">
      {icon}
      {children}
    </button>
  );
}
