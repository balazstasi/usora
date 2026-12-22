"use client";

import { ArrowBendUpLeft, CalendarCheck, Check, ClipboardText, Copy, Handshake, PaperPlaneTilt, ShieldCheck, Vault, Wallet } from "@phosphor-icons/react";
import { useConnectWallet, useWallets } from "@privy-io/react-auth";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { AcceptArt, CrownArt, SleepyArt, WorriedArt } from "@/components/art";
import { QrCard, ShareButtons, useCopy } from "@/components/ShareLink";
import { Button, ErrorNote, Loading, Message, Term, TopBar, Working } from "@/components/ui";
import { usePeople } from "@/hooks/usePeople";
import { useUsora } from "@/hooks/useUsora";
import { tusdAbi, usoraAbi } from "@/lib/abi";
import { fetchAgreement, guarantorUrl, needsGuarantor, readLinkToken, type Agreement } from "@/lib/agreements";
import { REAL_MONEY, TOKEN, USORA_ADDRESS, chain, publicClient } from "@/lib/chain";
import { errorMessage, fit, intervalLabel, money, shortAddr } from "@/lib/format";
import { sendTx, topUp, usdBalance } from "@/lib/wallet";

const same = (a?: string, b?: string) => !!a && a.toLowerCase() === b?.toLowerCase();

/** Lock in whatever arrived at the guarantor's payment address. */
async function settle(id: bigint, refundTo: Address) {
  const res = await fetch("/api/guarantee", { method: "POST", body: JSON.stringify({ id: id.toString(), refundTo }) });
  const json = (await res.json()) as { ok: boolean; state?: "waiting" | "short" | "locked" | "refunded" | "closed"; error?: string };
  if (!json.ok) throw new Error(json.error);
  return json.state!;
}

const payTo = (id: bigint, refundTo: Address) =>
  publicClient.readContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "guaranteeAddress", args: [id, refundTo] });

export default function GuarantorPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Guarantor />
    </Suspense>
  );
}

function Guarantor() {
  const { id: idParam } = useParams<{ id: string }>();
  const id = /^\d+$/.test(idParam) ? BigInt(idParam) : null;
  const refund = useSearchParams().get("refund");
  const me = useUsora();
  const { wallets } = useWallets();
  const [picked, setPicked] = useState<string>();
  const { connectWallet } = useConnectWallet({ onSuccess: ({ wallet }) => setPicked(wallet.address) });
  const q = useQuery({ queryKey: ["agreement", idParam], enabled: id !== null, refetchInterval: 3_000, queryFn: () => fetchAgreement(id!), retry: 1 });
  const a = q.data;
  const [linkToken, setLinkToken] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the hash is only readable after mount
  useEffect(() => setLinkToken(readLinkToken(window.location.hash)), []);
  const names = usePeople(a ? [a] : [], linkToken).people[idParam];

  if (id === null || (q.isError && !a)) return <Message art={<WorriedArt className="w-60" />} title="Not found" text="Check the link you got." />;
  if (!a || !me.ready) return <Loading />;
  if (!a.guarantee) return <Message art={<SleepyArt className="w-60" />} title="No need" text="This plan has no guarantor." />;
  if (a.status === "Cancelled") return <Message art={<SleepyArt className="w-60" />} title="Cancelled" text="Any money you locked went back to you." />;
  if (a.status === "Repaid") return <Message art={<CrownArt className="w-60" />} title="All paid" text="What was left of your money went back to you." />;

  // Signed in or not, any connected wallet will do.
  const wallet = wallets.find((w) => same(w.address, picked)) ?? me.wallet ?? wallets.find((w) => w.walletClientType !== "privy");

  if (needsGuarantor(a)) {
    if (same(me.address, a.borrower)) return <OwnPlan a={a} t={names?.t ?? null} />;
    if (refund && isAddress(refund)) return <Transfer a={a} refundTo={refund} />;
    return <Offer a={a} from={names?.borrower ?? null} wallet={wallet} onConnect={() => connectWallet()} />;
  }
  return <Locked a={a} wallet={wallet} onConnect={() => connectWallet()} />;
}

type WalletProps = { a: Agreement; wallet: ReturnType<typeof useWallets>["wallets"][number] | undefined; onConnect: () => void };

function OwnPlan({ a, t }: { a: Agreement; t: string | null }) {
  const url = guarantorUrl(window.location.origin, a.id, t);
  return (
    <div className="grid-paper flex min-h-full flex-col bg-sky">
      <TopBar />
      <div className="flex flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="chunk text-[2.1rem]">This one’s for a friend</h1>
        <QrCard value={url} title="Scan to open the link" />
      </div>
      <div className="px-5 pb-6">
        <ShareButtons url={url} text={`Can you be my guarantor for ${money(a.guarantee)}?`} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- say yes

function Offer({ a, from, wallet, onConnect }: WalletProps & { from: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const address = wallet?.address as Address | undefined;
  const balance = useQuery({
    queryKey: ["guarantor-balance", address],
    enabled: !!address,
    refetchInterval: 4_000,
    queryFn: () => usdBalance(address!),
  }).data;
  // Play money and gas, once per wallet.
  useEffect(() => {
    if (!REAL_MONEY && address) topUp(address).catch(() => {});
  }, [address]);
  const short = balance !== undefined && balance < a.guarantee;

  async function lock() {
    if (!wallet || !address) return;
    setErr(null);
    try {
      setStep(0);
      const to = await payTo(a.id, address);
      // If an earlier try already got here, don't pay twice.
      if ((await usdBalance(to)) < a.guarantee)
        await sendTx(wallet, (c) => c.writeContract({ address: TOKEN.address, abi: tusdAbi, functionName: "transfer", args: [to, a.guarantee] }));
      setStep(1);
      // From here the server finishes the job even if this page is closed.
      for (let i = 0; ; i++) {
        const state = await settle(a.id, address).catch(() => "waiting" as const);
        if (state === "locked") break;
        if (state === "refunded" || state === "closed") throw new Error("Someone else was faster. Your money is on its way back.");
        if (i >= 20) {
          router.replace(`/g/${a.id}?refund=${address}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 2_000));
      }
    } catch (e) {
      setErr(errorMessage(e));
    }
    setStep(-1);
  }

  return (
    <div className="grid-paper flex min-h-full flex-col bg-sky">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 pt-6 text-center">
        <AcceptArt className="w-full max-w-[210px]" />
        <h1 className="mt-3" data-testid="headline">
          <span className="text-lg font-semibold">Be my guarantor for</span>
          <span className="chunk block" style={{ fontSize: fit(money(a.guarantee), 320, 58) }}>
            {money(a.guarantee)}
          </span>
        </h1>
        <p className="font-medium">
          {a.note && `${a.note} · `}
          {/^0x0+$/.test(a.borrower) ? "Borrower joins later" : `From ${from ? `${from} (${shortAddr(a.borrower)})` : shortAddr(a.borrower)}`}
        </p>
      </div>
      <div className="mt-5 rounded-t-[30px] border-t-[2.5px] border-ink bg-white px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-6">
        <ul className="mb-6 space-y-3.5 font-medium" data-testid="terms">
          <Term tone="bg-sun" icon={<CalendarCheck size={24} weight="fill" />}>
            They borrow {money(a.principal)} and pay back <b className="whitespace-nowrap">{a.installments} × {money(a.totalRepay / BigInt(a.installments))}</b>, {intervalLabel(a.interval)}
          </Term>
          <Term tone="bg-tomato" icon={<Handshake size={24} weight="fill" />}>
            If they miss a payment, it comes out of your {money(a.guarantee)}
          </Term>
          <Term tone="bg-leaf" icon={<ArrowBendUpLeft size={24} weight="fill" />}>
            What’s left goes back to you when it’s repaid
          </Term>
        </ul>
        {other ? (
          <RefundForm onDone={(to) => router.replace(`/g/${a.id}?refund=${to}`)} onBack={() => setOther(false)} />
        ) : (
          <div className="space-y-3">
            <ErrorNote>{err ?? (short ? `${shortAddr(address)} has ${money(balance)}` : null)}</ErrorNote>
            {wallet ? (
              <>
                <Button tone="leaf" icon={<Vault size={24} weight="fill" />} disabled={balance === undefined || short} onClick={lock} data-testid="lock">
                  Lock {money(a.guarantee)}
                </Button>
                <button type="button" onClick={onConnect} className="w-full text-sm font-semibold underline underline-offset-4">
                  From {shortAddr(address)}. Use another wallet
                </button>
              </>
            ) : (
              <Button tone="leaf" icon={<Wallet size={24} weight="fill" />} onClick={onConnect} data-testid="connect">
                Pay with my wallet
              </Button>
            )}
            <Button tone="white" icon={<PaperPlaneTilt size={24} weight="fill" />} onClick={() => setOther(true)} data-testid="transfer">
              Send from an exchange
            </Button>
            <p className="text-center text-sm font-medium">No Usora account needed.</p>
          </div>
        )}
      </div>
      {step >= 0 && <Working steps={["Sending it over", "Locking it in"]} current={step} />}
    </div>
  );
}

function RefundForm({ onDone, onBack }: { onDone: (to: string) => void; onBack: () => void }) {
  const [to, setTo] = useState("");
  const bad = [TOKEN.address, USORA_ADDRESS].some((x) => same(x, to)) || /^0x0+$/.test(to);
  const ok = isAddress(to) && !bad;
  return (
    <div className="space-y-3">
      <label className="block font-bold" htmlFor="refund">
        Where should your money go back to?
      </label>
      <div className="relative">
        <input
          id="refund"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="0x…"
          value={to}
          onChange={(e) => setTo(e.target.value.trim())}
          className="line h-[60px] w-full rounded-[20px] bg-white pl-4 pr-16 text-base font-medium placeholder:text-neutral-500"
          data-testid="refund"
        />
        <button
          type="button"
          aria-label="Paste"
          onClick={() => navigator.clipboard.readText().then((t) => setTo(t.trim())).catch(() => {})}
          className="absolute inset-y-0 right-1 grid w-14 place-items-center"
        >
          <ClipboardText size={26} weight="fill" />
        </button>
      </div>
      <p className="text-sm font-medium">Your own wallet, or your exchange’s deposit address for {TOKEN.symbol} on {chain.name}. It can’t be changed later.</p>
      <Button tone="leaf" disabled={!ok} onClick={() => onDone(to)} data-testid="refund-next">
        {to && !ok ? "Check the address" : "Show where to send"}
      </Button>
      <button type="button" onClick={onBack} className="w-full py-1 font-semibold underline underline-offset-4">
        Back
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- pay by plain transfer

function Transfer({ a, refundTo }: { a: Agreement; refundTo: Address }) {
  const [copied, copy] = useCopy();
  const to = useQuery({ queryKey: ["pay-to", a.id.toString(), refundTo], queryFn: () => payTo(a.id, refundTo), staleTime: Infinity }).data;
  const arrived = useQuery({ queryKey: ["arrived", to], enabled: !!to, refetchInterval: 4_000, queryFn: () => usdBalance(to!) }).data ?? 0n;
  // Tells the server to watch this address, and to lock the money in as soon as it's there.
  const { refetch } = useQuery({ queryKey: ["settle", a.id.toString(), refundTo], refetchInterval: 20_000, retry: 1, queryFn: () => settle(a.id, refundTo) });
  useEffect(() => {
    if (arrived > 0n) refetch();
  }, [arrived, refetch]);

  if (!to) return <Loading />;
  const missing = a.guarantee - arrived;
  return (
    <div className="grid-paper flex min-h-full flex-col bg-sun">
      <TopBar />
      <div className="flex flex-1 flex-col items-center justify-center px-5 pb-4 text-center">
        <p className="text-lg font-semibold">{arrived > 0n && missing > 0n ? `${money(arrived)} is here. Now send` : "Send exactly"}</p>
        <h1 className="chunk" style={{ fontSize: fit(money(a.guarantee), 320, 52) }} data-testid="to-send">
          {money(missing > 0n ? missing : a.guarantee)}
        </h1>
        <p className="line mt-3 rounded-full bg-white px-4 py-1.5 font-bold">
          {TOKEN.symbol} on {chain.name} only
        </p>
        <QrCard value={to} title="Scan the address" testId="pay-to">
          <p className="mt-3 w-[196px] break-all text-xs font-medium">{to}</p>
        </QrCard>
        <p className="mt-5 font-medium" role="status">
          {missing > 0n ? "Waiting for it to arrive. You can close this page." : "It’s here. Locking it in…"}
        </p>
        <p className="mt-1 text-sm">Unused money goes back to {shortAddr(refundTo)}. If the exchange takes a fee, send a little more: extra comes back.</p>
      </div>
      <div className="px-5 pb-6">
        <Button tone="white" icon={copied ? <Check size={24} weight="bold" /> : <Copy size={24} weight="bold" />} onClick={() => copy(to)}>
          {copied ? "Copied" : "Copy address"}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- done

function Locked({ a, wallet, onConnect }: WalletProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiting = a.status !== "Active";
  const mine = same(wallet?.address, a.guarantor);

  async function backOut() {
    if (!wallet) return;
    setErr(null);
    setBusy(true);
    try {
      await sendTx(wallet, (c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "withdrawGuarantee", args: [a.id] }));
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid-paper flex min-h-full flex-col bg-leaf">
      <TopBar />
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <CrownArt className="w-52" />
        <h1 className="chunk mt-3 text-[2.2rem]" data-testid="guaranteed">
          {money(a.guaranteeLeft)} locked
        </h1>
        <p className="mt-3 flex items-center gap-2 text-lg font-medium">
          <ShieldCheck size={24} weight="fill" /> By {shortAddr(a.guarantor)}
        </p>
        <p className="mt-3 text-lg">
          {waiting
            ? "If nothing comes of it within 14 days, it goes back on its own."
            : `${a.paidCount} of ${a.installments} payments done. What’s left goes back at the end.`}
        </p>
      </div>
      {waiting && (
        <div className="space-y-3 px-5 pb-6">
          <ErrorNote>{err}</ErrorNote>
          <Button tone="white" busy={busy} onClick={mine ? backOut : onConnect} data-testid="back-out">
            {mine ? "I changed my mind" : "Yours? Connect that wallet to back out"}
          </Button>
        </div>
      )}
    </div>
  );
}
