"use client";

import { ArrowSquareOut, CalendarCheck, Check, Copy, HandCoins, Handshake, Lightning, ShareNetwork } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { zeroAddress, type Hex } from "viem";
import { AcceptArt, AskArt, CrownArt, SleepyArt, WorriedArt } from "@/components/art";
import { SignInButtons } from "@/components/Onboarding";
import { PunchCard } from "@/components/PunchCard";
import { Button, Confetti, ErrorNote, Loading, TopBar, Working, useNow } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";
import { tusdAbi, usoraAbi } from "@/lib/abi";
import { claimKeySlot, claimUrl, fetchAgreement, readClaimKey, schedule, signClaim, type Agreement } from "@/lib/agreements";
import { TUSD_ADDRESS, USORA_ADDRESS, explorer, publicClient } from "@/lib/chain";
import { dateTime, errorMessage, fit, intervalLabel, money, relative, shortAddr } from "@/lib/format";

export default function AgreementPage() {
  const { id: idParam } = useParams<{ id: string }>();
  const id = /^\d+$/.test(idParam) ? BigInt(idParam) : null;
  const me = useUsora();
  const now = useNow();

  const q = useQuery({
    queryKey: ["agreement", idParam],
    enabled: id !== null,
    refetchInterval: 3_000,
    queryFn: () => fetchAgreement(id!),
    retry: 1,
  });
  const a = q.data;

  const [claimKey, setClaimKey] = useState<Hex | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hash and localStorage are only readable after mount
    setClaimKey(readClaimKey(window.location.hash) ?? (localStorage.getItem(claimKeySlot(idParam)) as Hex | null));
  }, [idParam]);

  // When a payment is due, ask the keeper to collect it (at most every 20s).
  const lastPoke = useRef(0);
  useEffect(() => {
    if (!a || a.status !== "Active") return;
    const due = Math.min(a.installments, Math.floor((now - a.acceptedAt) / a.interval));
    if (due > a.paidCount && now - lastPoke.current > 20) {
      lastPoke.current = now;
      fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: a.id.toString() }) }).catch(() => {});
    }
  }, [a, now]);

  // Celebrate only when it happens in front of you, not on every visit.
  const seen = useRef<string | null>(null);
  const [party, setParty] = useState(0);
  const status = a?.status;
  useEffect(() => {
    if (!status) return;
     
    if (seen.current && seen.current !== status && (status === "Active" || status === "Repaid")) setParty((p) => p + 1);
    seen.current = status;
  }, [status]);

  if (id === null || (q.isError && !a)) return <Message art={<WorriedArt className="w-60" />} title="Not found" text="Check the link you got." />;
  if (!a || !me.ready) return <Loading />;

  const mine = me.address?.toLowerCase();
  const isLender = mine === a.lender.toLowerCase();
  const isBorrower = mine === a.borrower.toLowerCase();

  if (a.status === "Cancelled") return <Message art={<SleepyArt className="w-60" />} title="Cancelled" text="Nothing more to do here." />;

  if (a.status === "Requested") {
    if (isBorrower) return <Share a={a} claimKey={null} />;
    if (me.authenticated && !me.address) return <Loading />;
    if (me.authenticated && !isZero(a.lender) && !isLender)
      return <Message art={<WorriedArt className="w-60" />} title="Not for this wallet" text="Someone else was asked." />;
    return <Fund a={a} />;
  }

  if (a.status === "Open") {
    if (isLender) return <Share a={a} claimKey={claimKey} />;
    if (me.authenticated && !me.address) return <Loading />;
    const canClaim = isBorrower || (a.borrower === zeroAddress && !!claimKey);
    if (me.authenticated && !canClaim)
      return (
        <Message
          art={<WorriedArt className="w-60" />}
          title="Not for this wallet"
          text={a.borrower === zeroAddress ? "Open the full link you were sent." : "It was sent to another wallet."}
        />
      );
    return <Accept a={a} claimKey={claimKey} />;
  }

  return (
    <>
      <Running a={a} now={now} isBorrower={isBorrower} />
      {party > 0 && <Confetti key={party} />}
    </>
  );
}

function Message({ art, title, text }: { art: ReactNode; title: string; text: string }) {
  return (
    <div className="grid-paper flex min-h-full flex-col bg-blush">
      <TopBar />
      <div className="flex flex-1 flex-col items-center justify-center px-8 pb-24 text-center">
        {art}
        <h1 className="chunk mt-4 text-3xl">{title}</h1>
        <p className="mt-2 text-lg">{text}</p>
      </div>
    </div>
  );
}

function ChainLink({ a }: { a: Agreement }) {
  return (
    <a
      href={explorer.address(isZero(a.borrower) ? USORA_ADDRESS : a.borrower)}
      target="_blank"
      rel="noreferrer"
      aria-label="See it on Base"
      title="See it on Base"
      className="line grid size-12 place-items-center rounded-full bg-white"
    >
      <ArrowSquareOut size={22} weight="bold" />
    </a>
  );
}
const isZero = (x: string) => x === zeroAddress;

// ---------------------------------------------------------------- lender: hand over the link

function Share({ a, claimKey }: { a: Agreement; claimKey: Hex | null }) {
  const me = useUsora();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const asking = a.status === "Requested";
  const url = !isZero(a.claimSigner)
    ? claimKey && claimUrl(window.location.origin, a.id, claimKey)
    : `${window.location.origin}/a/${a.id}`;

  const copy = async () => {
    await navigator.clipboard.writeText(url!);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={`grid-paper flex min-h-full flex-col ${asking ? "bg-bubble" : "bg-leaf"}`}>
      <TopBar>
        <ChainLink a={a} />
      </TopBar>
      <div className="flex flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="chunk text-[2.1rem]">{url ? "Now share it" : "Link not here"}</h1>
        {url ? (
          <motion.div initial={{ rotate: -8, scale: 0.7 }} animate={{ rotate: -2, scale: 1 }} className="pop mt-6 rounded-[28px] bg-white p-5" data-testid="claim-link" data-url={url}>
            <QRCodeSVG value={url} size={212} level="M" title="Scan to open the link" />
            <p className="chunk mt-4 text-2xl">{money(a.principal)}</p>
            {a.note && <p className="font-medium">{a.note}</p>}
          </motion.div>
        ) : (
          <p className="line mt-5 rounded-2xl bg-white px-5 py-4 font-medium">It only lives on the device you made it on.</p>
        )}
        <p className="mt-6 text-lg font-semibold">
          {asking && isZero(a.lender)
            ? "First to say yes sends it to you."
            : url && !isZero(a.claimSigner)
              ? "First to open and accept gets it."
              : "Waiting for a yes."}
        </p>
      </div>
      <div className="space-y-3 px-5 pb-6 pt-5">
        <ErrorNote>{err}</ErrorNote>
        {url && (
          <div className="flex gap-3">
            <Button tone="sun" icon={copied ? <Check size={24} weight="bold" /> : <Copy size={24} weight="bold" />} onClick={copy}>
              {copied ? "Copied" : "Copy link"}
            </Button>
            {"share" in navigator && (
              <Button
                tone="white"
                className="!w-[70px] shrink-0 !px-0"
                aria-label="Share"
                onClick={() => navigator.share({ title: "Usora", text: asking ? `Can you lend me ${money(a.principal)}?` : `${money(a.principal)} for you`, url }).catch(() => {})}
              >
                <ShareNetwork size={26} weight="fill" />
              </Button>
            )}
          </div>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            setBusy(true);
            try {
              await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "cancel", args: [a.id] }));
            } catch (e) {
              setErr(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
          className="w-full py-3 font-semibold underline underline-offset-4"
        >
          {busy ? "Cancelling…" : asking ? "Cancel request" : "Cancel and get it back"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- recipient: say yes

function Accept({ a, claimKey }: { a: Agreement; claimKey: Hex | null }) {
  const me = useUsora();
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);

  async function accept() {
    if (!me.address) return;
    setErr(null);
    try {
      setStep(0);
      const allowance = (await publicClient.readContract({
        address: TUSD_ADDRESS,
        abi: tusdAbi,
        functionName: "allowance",
        args: [me.address, USORA_ADDRESS],
      })) as bigint;
      // Authorise the installments on top of whatever is already authorised for other plans.
      await me.runTx((c) =>
        c.writeContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "approve", args: [USORA_ADDRESS, allowance + a.totalRepay] }),
      );
      setStep(1);
      const sig = isZero(a.borrower) && claimKey ? await signClaim(claimKey, a.id, me.address) : "0x";
      await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "accept", args: [a.id, sig] }));
    } catch (e) {
      setErr(errorMessage(e));
      setStep(-1);
    }
  }

  return (
    <div className="grid-paper flex min-h-full flex-col bg-bubble">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 pt-6 text-center">
        <motion.div initial={{ scale: 0.5, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} className="w-full max-w-[250px]">
          <AcceptArt />
        </motion.div>
        <h1 className="mt-3" data-testid="headline">
          <span className="text-lg font-semibold">For you</span>
          <span className="chunk block" style={{ fontSize: fit(money(a.principal), 320, 58) }}>{money(a.principal)}</span>
        </h1>
        {a.note && <p className="text-lg font-medium">{a.note}</p>}
      </div>

      <div className="mt-5 rounded-t-[30px] border-t-[2.5px] border-ink bg-white px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-6">
        <ul className="mb-6 space-y-3.5 font-medium" data-testid="terms">
          <Term tone="bg-sun" icon={<HandCoins size={24} weight="fill" />}>
            Pay back <b>{money(a.totalRepay)}</b>
          </Term>
          <Term tone="bg-sky" icon={<CalendarCheck size={24} weight="fill" />}>
            <b>
              {a.installments} × {money(a.totalRepay / BigInt(a.installments))}
            </b>
            , {intervalLabel(a.interval)}
          </Term>
          <Term tone="bg-tomato" icon={<Lightning size={24} weight="fill" />}>
            Taken from your balance automatically
          </Term>
        </ul>
        {me.authenticated ? (
          <div className="space-y-3">
            <ErrorNote>{err}</ErrorNote>
            <Button tone="leaf" onClick={accept} disabled={!me.address} data-testid="accept">
              Agree and get {money(a.principal)}
            </Button>
          </div>
        ) : (
          <SignInButtons tone="sun" />
        )}
      </div>
      {step >= 0 && <Working steps={["Setting up payback", `Getting your ${money(a.principal)}`]} current={step} />}
    </div>
  );
}

// ---------------------------------------------------------------- lender: answer a request

function Fund({ a }: { a: Agreement }) {
  const me = useUsora();
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);
  const short = me.balances && me.balances.usd < a.principal;

  async function fund() {
    if (!me.address) return;
    setErr(null);
    try {
      setStep(0);
      const allowance = (await publicClient.readContract({
        address: TUSD_ADDRESS,
        abi: tusdAbi,
        functionName: "allowance",
        args: [me.address, USORA_ADDRESS],
      })) as bigint;
      await me.runTx((c) =>
        c.writeContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "approve", args: [USORA_ADDRESS, allowance + a.principal] }),
      );
      setStep(1);
      await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "fund", args: [a.id] }));
    } catch (e) {
      setErr(errorMessage(e));
      setStep(-1);
    }
  }

  return (
    <div className="grid-paper flex min-h-full flex-col bg-sky">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 pt-6 text-center">
        <motion.div initial={{ scale: 0.5, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} className="w-full max-w-[230px]">
          <AskArt />
        </motion.div>
        <h1 className="mt-3" data-testid="headline">
          <span className="text-lg font-semibold">Can you lend me</span>
          <span className="chunk block" style={{ fontSize: fit(money(a.principal), 320, 58) }}>
            {money(a.principal)}
          </span>
        </h1>
        {a.note && <p className="text-lg font-medium">{a.note}</p>}
        <p className="text-sm font-medium">From {shortAddr(a.borrower)}</p>
      </div>

      <div className="mt-5 rounded-t-[30px] border-t-[2.5px] border-ink bg-white px-5 pb-[max(24px,env(safe-area-inset-bottom))] pt-6">
        <ul className="mb-6 space-y-3.5 font-medium" data-testid="terms">
          <Term tone="bg-leaf" icon={<HandCoins size={24} weight="fill" />}>
            You get back <b>{money(a.totalRepay)}</b>
          </Term>
          <Term tone="bg-sun" icon={<CalendarCheck size={24} weight="fill" />}>
            <b>
              {a.installments} × {money(a.totalRepay / BigInt(a.installments))}
            </b>
            , {intervalLabel(a.interval)}
          </Term>
          <Term tone="bg-bubble" icon={<Handshake size={24} weight="fill" />}>
            It’s a promise. Only lend to people you trust.
          </Term>
        </ul>
        {me.authenticated ? (
          <div className="space-y-3">
            <ErrorNote>{err ?? (short ? `You have ${money(me.balances!.usd)}` : null)}</ErrorNote>
            <Button tone="leaf" onClick={fund} disabled={!me.address || !me.balances || short} data-testid="fund">
              Send {money(a.principal)}
            </Button>
          </div>
        ) : (
          <SignInButtons tone="sun" />
        )}
      </div>
      {step >= 0 && <Working steps={["Getting it ready", `Sending ${money(a.principal)}`]} current={step} />}
    </div>
  );
}

function Term({ tone, icon, children }: { tone: string; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5">
      <span className={`line grid size-11 shrink-0 place-items-center rounded-xl ${tone}`}>{icon}</span>
      <span>{children}</span>
    </li>
  );
}

// ---------------------------------------------------------------- both: watch it come back

function Running({ a, now, isBorrower }: { a: Agreement; now: number; isBorrower: boolean }) {
  const me = useUsora();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rows = schedule(a, now);
  const next = rows.find((r) => r.state !== "paid");
  const done = a.status === "Repaid";
  const late = next?.state === "late";
  const low = isBorrower && next && me.balances && me.balances.usd < next.amount;

  return (
    <div className={`grid-paper flex min-h-full flex-col transition-colors duration-500 ${done ? "bg-leaf" : late ? "bg-tomato" : "bg-sky"}`}>
      <TopBar>
        <ChainLink a={a} />
      </TopBar>
      <div className="flex flex-1 flex-col justify-center px-5 pb-6">
        <div className="pb-6 text-center">
          {done ? (
            <>
              <CrownArt className="mx-auto w-52" />
              <h1 className="chunk mt-1 text-[2.4rem]">Fully repaid</h1>
            </>
          ) : (
            next && (
              <>
                <p className="text-lg font-semibold">{late ? "Late" : "Next"}</p>
                <h1 className="chunk" style={{ fontSize: fit(money(next.amount), 320, 62) }} data-testid="next-amount">
                  {money(next.amount)}
                </h1>
                <p className="mt-1.5 text-lg font-semibold tabular-nums" data-testid="next-due">
                  {next.due > now ? relative(next.due, now) : late ? dateTime(next.due) : "Collecting now"}
                </p>
              </>
            )
          )}
        </div>
        <PunchCard a={a} rows={rows} now={now} />
      </div>
      {isBorrower && !done && (
        <div className="space-y-3 px-5 pb-6">
          <ErrorNote>{err ?? (low ? "Balance too low for the next payment." : null)}</ErrorNote>
          <Button
            tone="sun"
            busy={busy}
            icon={<Lightning size={24} weight="fill" />}
            onClick={async () => {
              setErr(null);
              setBusy(true);
              try {
                await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "payNext", args: [a.id] }));
              } catch (e) {
                setErr(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
            data-testid="pay-next"
          >
            Pay next now
          </Button>
        </div>
      )}
    </div>
  );
}
