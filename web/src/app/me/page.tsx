"use client";

import { ArrowSquareOut, Check, Copy, Export, Plus, SignOut } from "@phosphor-icons/react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CoinFace } from "@/components/art";
import { Onboarding } from "@/components/Onboarding";
import { Button, ErrorNote, Loading, Money } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";
import { explorer } from "@/lib/chain";
import { errorMessage, shortAddr } from "@/lib/format";

export default function Me() {
  const me = useUsora();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (!me.ready) return <Loading />;
  if (!me.authenticated) return <Onboarding />;

  return (
    <div className="flex min-h-full flex-col">
      <section className="grid-paper flex flex-col items-center border-b-[2.5px] border-ink bg-sky px-6 pb-8 pt-10 text-center">
        <CoinFace className="size-32" mood="cool" />
        <h1 className="mt-4 max-w-full truncate text-xl font-bold">{me.displayName ?? "Your wallet"}</h1>
        <div className="chunk mt-1 text-3xl">{me.balances && <Money value={me.balances.usd} />}</div>
      </section>
      <div className="flex-1 space-y-3.5 px-5 pb-12 pt-6">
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
        <ErrorNote>{note}</ErrorNote>
        {me.address && (
          <Link href="/out" className="pop press flex min-h-[58px] items-center justify-center gap-2.5 rounded-[20px] bg-white text-lg font-bold">
            <Export size={24} weight="fill" /> Move money out
          </Link>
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

function Item({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex h-[60px] w-full items-center gap-3.5 px-5 text-left font-semibold">
      {icon}
      {children}
    </button>
  );
}
