"use client";

import { ArrowSquareOut, Bell, CalendarCheck, HandCoins, Handshake, Lightning, ShieldCheck, Star, Timer, Vault } from "@phosphor-icons/react";
import { useLinkAccount } from "@privy-io/react-auth";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { zeroAddress, type Hex } from "viem";
import { AcceptArt, AskArt, CrownArt, SleepyArt, WorriedArt } from "@/components/art";
import { useNameField } from "@/components/NameField";
import { SignInButtons } from "@/components/Onboarding";
import { PunchCard } from "@/components/PunchCard";
import { QrCard, ShareButtons } from "@/components/ShareLink";
import { Button, Confetti, ErrorNote, Loading, Message, Term, TopBar, Working, useNow } from "@/components/ui";
import { usePeople, useProfile, type Names } from "@/hooks/usePeople";
import { useUsora } from "@/hooks/useUsora";
import { usoraAbi } from "@/lib/abi";
import {
  claimKeySlot,
  claimUrl,
  dueCount,
  fetchAgreement,
  fetchRecord,
  graceEnds,
  graceOf,
  guarantorUrl,
  maxOwed,
  needsGuarantor,
  nudge,
  owedNow,
  readClaimKey,
  readLinkToken,
  schedule,
  signClaim,
  type Agreement,
} from "@/lib/agreements";
import { USORA_ADDRESS, explorer } from "@/lib/chain";
import { dateTime, duration, errorMessage, fit, intervalLabel, money, relative, shortAddr } from "@/lib/format";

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
  const [linkToken, setLinkToken] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hash and localStorage are only readable after mount
    setClaimKey(readClaimKey(window.location.hash) ?? (localStorage.getItem(claimKeySlot(idParam)) as Hex | null));
    setLinkToken(readLinkToken(window.location.hash));
  }, [idParam]);

  const { people, settled } = usePeople(a ? [a] : [], linkToken);
  const names = people[idParam] ?? NOBODY;

  // Make sure the server has a timer for this plan, and nudge it when a payment is due (at most every 20s).
  const lastPoke = useRef(0);
  useEffect(() => {
    if (!a || a.status !== "Active") return;
    if (!lastPoke.current || (dueCount(a, now) > a.paidCount && now - lastPoke.current > 20)) {
      lastPoke.current = now;
      nudge(a.id);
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
    if (isBorrower) return settled ? <Share a={a} claimKey={null} t={names.t} /> : <Loading />;
    if (me.authenticated && !me.address) return <Loading />;
    if (me.authenticated && !isZero(a.lender) && !isLender)
      return <Message art={<WorriedArt className="w-60" />} title="Not for this wallet" text="Someone else was asked." />;
    return <Fund a={a} from={names.borrower} />;
  }

  if (a.status === "Open") {
    if (isLender) return settled ? <Share a={a} claimKey={claimKey} t={names.t} /> : <Loading />;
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
    return <Accept a={a} claimKey={claimKey} from={names.lender} t={names.t} />;
  }

  return (
    <>
      <Running a={a} now={now} isLender={isLender} isBorrower={isBorrower} names={names} />
      {party > 0 && <Confetti key={party} />}
    </>
  );
}

const NOBODY: Names = { lender: null, borrower: null, t: null };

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

function Share({ a, claimKey, t }: { a: Agreement; claimKey: Hex | null; t: string | null }) {
  const me = useUsora();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const asking = a.status === "Requested";
  // Nobody can lend until the guarantor's money is in, so that link goes out first.
  const guarantorFirst = asking && needsGuarantor(a);
  const { origin } = window.location;
  const url = guarantorFirst
    ? guarantorUrl(origin, a.id, t)
    : !isZero(a.claimSigner)
      ? claimKey && claimUrl(origin, a.id, claimKey, t)
      : claimUrl(origin, a.id, null, t);

  return (
    <div className={`grid-paper flex min-h-full flex-col ${guarantorFirst ? "bg-sky" : asking ? "bg-bubble" : "bg-leaf"}`}>
      <TopBar>
        <ChainLink a={a} />
      </TopBar>
      <div className="flex flex-1 flex-col items-center justify-center px-5 text-center">
        <h1 className="chunk text-[2.1rem]" data-testid="share-title">
          {guarantorFirst ? "First, a guarantor" : url ? "Now share it" : "Link not here"}
        </h1>
        {url ? (
          <QrCard key={url} value={url} title="Scan to open the link" testId={guarantorFirst ? "guarantor-link" : "claim-link"}>
            <p className="chunk mt-4 text-2xl">{money(guarantorFirst ? a.guarantee : a.principal)}</p>
            <p className="font-medium">{guarantorFirst ? "to lock as guarantor" : a.note}</p>
          </QrCard>
        ) : (
          <p className="line mt-5 rounded-2xl bg-white px-5 py-4 font-medium">It only lives on the device you made it on.</p>
        )}
        <p className="mt-6 text-lg font-semibold">
          {guarantorFirst
            ? "Send this to someone who trusts you. They don’t need an account."
            : asking && isZero(a.lender)
              ? "First to say yes sends it to you."
              : url && !isZero(a.claimSigner)
                ? "First to open and accept gets it."
                : "Waiting for a yes."}
        </p>
        {a.depositLeft > 0n && <p className="mt-1 font-medium">Your {money(a.depositLeft)} deposit is locked.</p>}
        {asking && a.guaranteeLeft > 0n && <p className="mt-1 font-medium">Your guarantor locked {money(a.guaranteeLeft)}.</p>}
      </div>
      <div className="space-y-3 px-5 pb-6 pt-5">
        <ErrorNote>{err}</ErrorNote>
        {url && (
          <ShareButtons
            url={url}
            text={
              guarantorFirst
                ? `Can you be my guarantor for ${money(a.guarantee)}?`
                : asking
                  ? `Can you lend me ${money(a.principal)}?`
                  : `${money(a.principal)} for you`
            }
          />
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

function Accept({ a, claimKey, from, t }: { a: Agreement; claimKey: Hex | null; from: string | null; t: string | null }) {
  const me = useUsora();
  const myName = useNameField();
  const waiting = needsGuarantor(a);
  const short = a.deposit > 0n && !!me.balances && me.balances.usd < a.deposit;
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);

  async function accept() {
    if (!me.address) return;
    setErr(null);
    try {
      setStep(0);
      await myName.submit();
      await me.authorise(a.deposit + maxOwed(a));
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
          <span className="text-lg font-semibold">{from ? `For you, from ${from}` : "For you"}</span>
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
          {a.deposit > 0n && (
            <Term tone="bg-leaf" icon={<Vault size={24} weight="fill" />}>
              You lock <b>{money(a.deposit)}</b> now, back at the end
            </Term>
          )}
          {a.guarantee > 0n && (
            <Term tone="bg-bubble" icon={<ShieldCheck size={24} weight="fill" />}>
              {waiting ? "Needs a guarantor to lock" : "Your guarantor locked"} <b>{money(a.guarantee)}</b>
            </Term>
          )}
          <LateFee a={a} />
        </ul>
        {me.authenticated ? (
          <div className="space-y-3">
            {!waiting && myName.field}
            <ErrorNote>{err ?? (short && !waiting ? `You need ${money(a.deposit)} for the deposit.` : null)}</ErrorNote>
            {waiting ? (
              <ShareButtons
                url={guarantorUrl(window.location.origin, a.id, t)}
                text={`Can you be my guarantor for ${money(a.guarantee)}?`}
                label="Copy guarantor link"
              />
            ) : (
              <Button tone="leaf" onClick={accept} disabled={!me.address || short || !!myName.problem} data-testid="accept">
                {myName.problem ?? `Agree and get ${money(a.principal)}`}
              </Button>
            )}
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

function Fund({ a, from }: { a: Agreement; from: string | null }) {
  const me = useUsora();
  const myName = useNameField();
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);
  const short = me.balances && me.balances.usd < a.principal;
  const waiting = needsGuarantor(a);
  const record = useQuery({ queryKey: ["record", a.borrower], queryFn: () => fetchRecord(a.borrower) }).data;
  const behind = !!record?.overdue;
  const locked = a.deposit + a.guarantee;

  async function fund() {
    if (!me.address) return;
    setErr(null);
    try {
      setStep(0);
      await myName.submit();
      await me.authorise(a.principal);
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
          <span className="text-lg font-semibold">{from ? `${from} asks you for` : "Can you lend me"}</span>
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
          {locked > 0n && (
            <Term tone="bg-sky" icon={<ShieldCheck size={24} weight="fill" />}>
              <span data-testid="cover">
                If they don’t pay, <b>{money(locked < a.totalRepay ? locked : a.totalRepay)}</b> is covered
                <span className="block text-sm">
                  {[a.deposit > 0n && `${money(a.deposit)} deposit`, a.guarantee > 0n && `${money(a.guarantee)} ${waiting ? "guarantor, not there yet" : "guarantor"}`]
                    .filter(Boolean)
                    .join(" + ")}
                </span>
              </span>
            </Term>
          )}
          {locked < a.totalRepay && (
            <Term tone="bg-bubble" icon={<Handshake size={24} weight="fill" />}>
              {locked > 0n ? `The other ${money(a.totalRepay - locked)} is a promise.` : "It’s a promise."} Only lend what you can lose.
            </Term>
          )}
          <LateFee a={a} />
          {record && (
            <Term tone={behind ? "bg-tomato" : "bg-white"} icon={<Star size={24} weight="fill" />}>
              <span data-testid="record">
                {behind
                  ? "Late on another plan right now"
                  : record.onTime + record.late > 0
                    ? `Paid ${record.onTime} of ${record.onTime + record.late} on time before`
                    : "No payments on Usora yet"}
              </span>
            </Term>
          )}
        </ul>
        {me.authenticated ? (
          <div className="space-y-3">
            {!waiting && !behind && myName.field}
            <ErrorNote>
              {err ??
                (waiting
                  ? "Waiting for their guarantor. Come back in a bit."
                  : behind
                    ? "They have to catch up on their other plan first."
                    : short
                      ? `You have ${money(me.balances!.usd)}`
                      : null)}
            </ErrorNote>
            <Button tone="leaf" onClick={fund} disabled={!me.address || !me.balances || short || waiting || behind || !!myName.problem} data-testid="fund">
              {myName.problem ?? `Send ${money(a.principal)}`}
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

function LateFee({ a }: { a: Agreement }) {
  if (!a.lateFee) return null;
  return (
    <Term tone="bg-tomato" icon={<Timer size={24} weight="fill" />}>
      <b>{money(a.lateFee)}</b> fee once a payment is {duration(graceOf(a.interval))} late
    </Term>
  );
}

// ---------------------------------------------------------------- both: watch it come back

function Running({ a, now, isLender, isBorrower, names }: { a: Agreement; now: number; isLender: boolean; isBorrower: boolean; names: Names }) {
  const me = useUsora();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rows = schedule(a, now);
  const next = rows.find((r) => r.state !== "paid");
  const done = a.status === "Repaid";
  const late = next?.state === "late";
  const owed = done ? 0n : owedNow(a, now);
  const low = isBorrower && next && me.balances && me.balances.usd < owed;
  const ends = graceEnds(a);
  const locked = a.depositLeft + a.guaranteeLeft;
  const pair = isLender ? names.borrower && `${names.borrower} pays you back` : names.lender && (isBorrower ? `You pay ${names.lender} back` : null);

  return (
    <div className={`grid-paper flex min-h-full flex-col transition-colors duration-500 ${done ? "bg-leaf" : late ? "bg-tomato" : "bg-sky"}`}>
      <TopBar>
        {pair && (
          <p className="min-w-0 flex-1 truncate text-center font-bold" data-testid="pair">
            {pair}
          </p>
        )}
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
                <h1 className="chunk" style={{ fontSize: fit(money(owed), 320, 62) }} data-testid="next-amount">
                  {money(owed)}
                </h1>
                <p className="mt-1.5 text-lg font-semibold tabular-nums" data-testid="next-due">
                  {next.due > now ? relative(next.due, now) : late ? dateTime(next.due) : "Collecting now"}
                </p>
                {ends !== null && ends > now && (locked > 0n || a.lateFee > 0n) && (
                  <p className="mt-1 font-medium" data-testid="grace">
                    Not paid {relative(ends, now)}? {a.lateFee > 0n && `${money(a.lateFee)} fee. `}
                    {locked > 0n && "Then the locked money pays."}
                  </p>
                )}
              </>
            )
          )}
        </div>
        <PunchCard a={a} rows={rows} now={now} />
        {locked > 0n && (
          <p className="mt-4 flex items-center justify-center gap-2 text-center font-semibold" data-testid="locked">
            <ShieldCheck size={22} weight="fill" className="shrink-0" />
            Locked: {[a.depositLeft > 0n && `${money(a.depositLeft)} deposit`, a.guaranteeLeft > 0n && `${money(a.guaranteeLeft)} guarantor`].filter(Boolean).join(" + ")}
          </p>
        )}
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
                nudge(a.id); // so the lender hears about it now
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
      {(isLender || isBorrower) && !done && <AddEmail text={isBorrower ? "Email me before it’s due" : "Email me when it’s paid"} />}
    </div>
  );
}

/** For guests and wallet-only accounts: without an email there is no way to reach them. */
function AddEmail({ text }: { text: string }) {
  const { profile } = useProfile();
  const { linkEmail } = useLinkAccount();
  if (!profile || profile.email) return null;
  return (
    <div className="px-5 pb-6">
      <Button tone="white" icon={<Bell size={24} weight="fill" />} onClick={() => linkEmail()} data-testid="add-email">
        {text}
      </Button>
    </div>
  );
}
