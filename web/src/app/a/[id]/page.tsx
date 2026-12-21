"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState } from "react";
import { zeroAddress, type Hex } from "viem";
import { tusdAbi, usoraAbi } from "@/lib/abi";
import { TUSD_ADDRESS, USORA_ADDRESS, explorer, publicClient } from "@/lib/chain";
import { claimUrl, fetchAgreement, readClaimKey, schedule, signClaim, type Agreement } from "@/lib/agreements";
import { dateTime, errorMessage, intervalLabel, money, relative, shortAddr } from "@/lib/format";
import { useUsora } from "@/hooks/useUsora";
import { statusPill } from "@/components/Dashboard";
import { Button, Card, CopyButton, ErrorNote, Eyebrow, Spinner, Steps, useNow } from "@/components/ui";

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <AgreementPage />
    </Suspense>
  );
}

function Loading() {
  return (
    <div className="grid min-h-[50vh] place-items-center text-ink-faint">
      <Spinner />
    </div>
  );
}

function AgreementPage() {
  const { id: idParam } = useParams<{ id: string }>();
  const isNew = useSearchParams().get("new") === "1";
  const id = /^\d+$/.test(idParam) ? BigInt(idParam) : null;
  const me = useUsora();
  const now = useNow(1000);

  const q = useQuery({
    queryKey: ["agreement", idParam],
    enabled: id !== null,
    refetchInterval: 3_000,
    queryFn: () => fetchAgreement(id!),
    retry: 1,
  });

  const [claimKey, setClaimKey] = useState<Hex | null>(null);
  useEffect(() => {
    const fromHash = readClaimKey(window.location.hash);
    const stored = localStorage.getItem(`usora:key:${idParam}`) as Hex | null;
    setClaimKey(fromHash ?? stored);
  }, [idParam]);

  // When a payment is due, ask the keeper to collect it (at most every 20s).
  const lastPoke = useRef(0);
  const a = q.data;
  useEffect(() => {
    if (!a || a.status !== "Active") return;
    const dueCount = Math.min(a.installments, Math.floor((now - a.acceptedAt) / a.interval));
    if (dueCount > a.paidCount && now - lastPoke.current > 20) {
      lastPoke.current = now;
      fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: a.id.toString() }) }).catch(() => {});
    }
  }, [a, now]);

  if (id === null || q.isError) {
    return (
      <Card className="mx-auto mt-10 max-w-md p-8 text-center">
        <h1 className="display text-3xl">Agreement not found</h1>
        <p className="mt-2 text-sm text-ink-soft">Check the link you were sent.</p>
      </Card>
    );
  }
  if (!a) return <Loading />;

  const mine = me.address?.toLowerCase();
  const isLender = mine === a.lender.toLowerCase();
  const isBorrower = mine === a.borrower.toLowerCase();
  const linkMode = a.claimSigner !== zeroAddress;
  const canClaim = a.status === "Open" && !isLender && (isBorrower || (a.borrower === zeroAddress && !!claimKey));

  return (
    <div className="rise grid gap-8 pt-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-8">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <Eyebrow>Agreement #{a.id.toString()}</Eyebrow>
            {statusPill(a, now)}
          </div>
          <h1 className="display mt-3 text-[clamp(2.5rem,6vw,4.25rem)] leading-none num" data-testid="headline">
            {money(a.principal)} <span className="text-ink-faint">→</span> {money(a.totalRepay)}
          </h1>
          {a.note && <p className="mt-3 text-lg text-ink-soft">“{a.note}”</p>}
          <Terms a={a} isLender={isLender} isBorrower={isBorrower} />
        </div>

        <Ledger a={a} now={now} />
        <Parties a={a} isLender={isLender} isBorrower={isBorrower} />
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        {a.status === "Open" && isLender && <ShareCard a={a} claimKey={claimKey} isNew={isNew} linkMode={linkMode} />}
        {a.status === "Open" && isLender && <CancelCard a={a} />}
        {a.status === "Open" && !isLender && (
          canClaim || !me.authenticated ? (
            <AcceptCard a={a} claimKey={claimKey} canClaim={canClaim} />
          ) : (
            <Card className="p-6 text-sm text-ink-soft">
              {a.borrower !== zeroAddress
                ? "This agreement is meant for a different wallet."
                : "Open this page from the exact link you were sent to accept it."}
            </Card>
          )
        )}
        {a.status === "Active" && <ActiveCard a={a} now={now} isBorrower={isBorrower} isLender={isLender} />}
        {a.status === "Repaid" && (
          <Card className="p-6">
            <div className="display text-3xl text-forest">Fully repaid</div>
            <p className="mt-2 text-sm text-ink-soft num">
              All {a.installments} payments, {money(a.repaid)} in total, went back to the lender.
            </p>
          </Card>
        )}
        {a.status === "Cancelled" && (
          <Card className="p-6 text-sm text-ink-soft">The sender cancelled this offer and got the money back.</Card>
        )}
        <Link href="/" className="block px-1 text-sm text-ink-soft underline decoration-rule underline-offset-4 hover:text-ink">
          ← Back to overview
        </Link>
      </aside>
    </div>
  );
}

function Terms({ a, isLender, isBorrower }: { a: Agreement; isLender: boolean; isBorrower: boolean }) {
  const each = a.totalRepay / BigInt(a.installments);
  const recipientView = !isLender && (isBorrower || a.status === "Open");
  const plan = (
    <>
      <b className="num">{money(a.totalRepay)}</b> in <b>{a.installments}</b> payment{a.installments > 1 ? "s" : ""} of about{" "}
      <b className="num">{money(each)}</b>, {intervalLabel(a.interval)}
      {a.acceptedAt ? `, from ${dateTime(a.acceptedAt + a.interval)}` : ", the first one a period after accepting"}
    </>
  );
  return (
    <p className="mt-5 max-w-2xl text-[17px] leading-relaxed" data-testid="terms">
      {isLender ? (
        <>
          You send <b className="num">{money(a.principal)}</b>. They pay you back {plan}. Payments are collected automatically
          from their balance on each due date.
        </>
      ) : recipientView ? (
        <>
          You receive <b className="num">{money(a.principal)}</b>. You pay back {plan}. Payments are collected automatically from
          your balance on each due date.
        </>
      ) : (
        <>
          The recipient got <b className="num">{money(a.principal)}</b> and pays back {plan}.
        </>
      )}
    </p>
  );
}

function Ledger({ a, now }: { a: Agreement; now: number }) {
  const rows = schedule(a, now);
  const pct = Math.round((Number(a.repaid) / Number(a.totalRepay)) * 100);
  return (
    <Card className="p-6">
      <div className="flex items-baseline justify-between">
        <Eyebrow>Payback schedule</Eyebrow>
        <span className="num text-sm text-ink-soft" data-testid="progress">
          {money(a.repaid)} of {money(a.totalRepay)} repaid
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-deep">
        <div className="h-full rounded-full bg-forest transition-all duration-700" style={{ width: `${pct}%` }} />
      </div>
      <ol className="mt-5 space-y-3">
        {rows.map((r) => (
          <li key={r.index} className="flex items-baseline text-sm" data-testid={`installment-${r.index}`} data-state={r.state}>
            <span className="num w-7 text-ink-faint">{r.index + 1}</span>
            <span className={r.state === "paid" ? "text-ink-soft" : ""}>
              {a.acceptedAt ? dateTime(r.due, a.interval < 3600) : `~${dateTime(r.due)}`}
            </span>
            <span className="leader" />
            <span className={`num font-medium ${r.state === "paid" ? "text-ink-soft line-through decoration-ink-faint/50" : ""}`}>
              {money(r.amount)}
            </span>
            <span className="ml-3 w-24 text-right text-xs">
              {r.state === "paid" && <span className="text-forest">Paid ✓</span>}
              {r.state === "due" && <span className="text-amber">Collecting…</span>}
              {r.state === "late" && <span className="text-brick">Late</span>}
              {r.state === "upcoming" && <span className="text-ink-faint">{a.acceptedAt ? relative(r.due, now) : "Scheduled"}</span>}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Parties({ a, isLender, isBorrower }: { a: Agreement; isLender: boolean; isBorrower: boolean }) {
  const row = (label: string, addr: string, you: boolean) => (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <span className="text-ink-soft">{label}</span>
      {addr === zeroAddress ? (
        <span className="text-ink-faint">Whoever accepts the link</span>
      ) : (
        <a href={explorer.address(addr)} target="_blank" rel="noreferrer" className="font-mono text-xs underline decoration-rule underline-offset-2">
          {shortAddr(addr)}
          {you ? " (you)" : ""}
        </a>
      )}
    </div>
  );
  return (
    <div className="space-y-2 border-t border-rule pt-5">
      {row("Sender", a.lender, isLender)}
      {row("Recipient", a.borrower, isBorrower)}
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-ink-soft">Contract</span>
        <a href={explorer.address(USORA_ADDRESS)} target="_blank" rel="noreferrer" className="font-mono text-xs underline decoration-rule underline-offset-2">
          {shortAddr(USORA_ADDRESS)} on Base Sepolia
        </a>
      </div>
    </div>
  );
}

function ShareCard({ a, claimKey, isNew, linkMode }: { a: Agreement; claimKey: Hex | null; isNew: boolean; linkMode: boolean }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = linkMode ? (claimKey ? claimUrl(origin, a.id, claimKey) : null) : `${origin}/a/${a.id}`;
  return (
    <Card className="p-6">
      <div className="display text-3xl">{isNew ? "Your money is locked in." : "Waiting for them to accept"}</div>
      <p className="mt-2 text-sm text-ink-soft">
        Send this link to the person. When they accept the plan, the money goes to them and the schedule starts.
      </p>
      {url ? (
        <>
          <div className="mt-4 break-all rounded-xl bg-paper-deep px-3 py-2 font-mono text-xs" data-testid="claim-link">
            {url}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={url} label="Copy link" />
            {typeof navigator !== "undefined" && "share" in navigator && (
              <Button
                variant="secondary"
                onClick={() => navigator.share({ title: "Usora", text: `I'm sending you ${money(a.principal)} with a payback plan`, url }).catch(() => {})}
              >
                Share…
              </Button>
            )}
          </div>
          {linkMode && <p className="mt-3 text-xs text-ink-faint">Anyone with this link can accept, so share it only with the right person.</p>}
        </>
      ) : (
        <p className="mt-4 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber">
          The link is stored on the device you created it on. Open Usora there to copy it, or cancel and create a new one.
        </p>
      )}
    </Card>
  );
}

function CancelCard({ a }: { a: Agreement }) {
  const me = useUsora();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="px-1">
      <ErrorNote>{err}</ErrorNote>
      <button
        className="text-sm text-brick underline decoration-brick/30 underline-offset-4 disabled:opacity-50"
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
      >
        {busy ? "Cancelling…" : `Cancel and get ${money(a.principal)} back`}
      </button>
    </div>
  );
}

function AcceptCard({ a, claimKey, canClaim }: { a: Agreement; claimKey: Hex | null; canClaim: boolean }) {
  const me = useUsora();
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);

  if (!me.authenticated) {
    return (
      <Card className="p-6">
        <div className="display text-3xl">Someone is sending you {money(a.principal)}</div>
        <p className="mt-2 text-sm text-ink-soft">Sign in to read the plan and accept it. It takes a few seconds and you don't need any crypto.</p>
        <div className="mt-5 flex flex-col gap-2">
          <Button onClick={() => me.login()} data-testid="accept-signin">Sign in with email or Google</Button>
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
          >
            Continue as guest
          </Button>
        </div>
      </Card>
    );
  }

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
      const sig = a.borrower === zeroAddress && claimKey ? await signClaim(claimKey, a.id, me.address) : "0x";
      await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "accept", args: [a.id, sig] }));
      setStep(2);
    } catch (e) {
      setErr(errorMessage(e));
      setStep(-1);
    }
  }

  return (
    <Card className="p-6">
      <div className="display text-3xl">Accept {money(a.principal)}?</div>
      <ul className="mt-4 space-y-2 text-sm text-ink-soft">
        <li>• You receive <b className="text-ink num">{money(a.principal)}</b> right away.</li>
        <li>
          • You pay back <b className="text-ink num">{money(a.totalRepay)}</b>: {a.installments} payment{a.installments > 1 ? "s" : ""},{" "}
          {intervalLabel(a.interval)}.
        </li>
        <li>• Each payment is collected from your Usora balance on its due date. Keep enough in it.</li>
      </ul>
      <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-[var(--forest)]"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          data-testid="agree"
        />
        I agree to this payback plan.
      </label>
      <div className="mt-5 space-y-3">
        <ErrorNote>{err}</ErrorNote>
        {step >= 0 ? (
          <Steps steps={["Authorizing the payback plan", `Receiving ${money(a.principal)}`, "Done"]} current={step} />
        ) : (
          <Button className="w-full py-3 text-base" disabled={!agreed || !canClaim || !me.address} onClick={accept} data-testid="accept">
            Accept and receive {money(a.principal)}
          </Button>
        )}
      </div>
    </Card>
  );
}

function ActiveCard({ a, now, isBorrower, isLender }: { a: Agreement; now: number; isBorrower: boolean; isLender: boolean }) {
  const me = useUsora();
  const [busy, setBusy] = useState<"pay" | "collect" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = schedule(a, now);
  const next = rows.find((r) => r.state !== "paid");
  const due = rows.filter((r) => r.state === "due" || r.state === "late");
  const short = isBorrower && me.balances && next && me.balances.usd < next.amount;

  return (
    <Card className="p-6">
      {next && (
        <>
          <Eyebrow>Next payment</Eyebrow>
          <div className="mt-2 display num text-4xl" data-testid="next-amount">
            {money(next.amount)}
          </div>
          <div className="mt-1 text-sm text-ink-soft num" data-testid="next-due">
            {next.due > now ? `due ${relative(next.due, now)} · ${dateTime(next.due, a.interval < 3600)}` : "due now, collecting…"}
          </div>
        </>
      )}
      {isLender && <p className="mt-4 text-sm text-ink-soft">Payments arrive in your balance automatically. You don't need to do anything.</p>}
      {short && (
        <p className="mt-4 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber">
          Your balance is lower than the next payment. Add money before the due date so it isn't late.
        </p>
      )}
      <div className="mt-5 space-y-2">
        <ErrorNote>{err}</ErrorNote>
        {isBorrower && (
          <Button
            variant="secondary"
            className="w-full"
            busy={busy === "pay"}
            onClick={async () => {
              setErr(null);
              setBusy("pay");
              try {
                await me.runTx((c) => c.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "payNext", args: [a.id] }));
              } catch (e) {
                setErr(errorMessage(e));
              } finally {
                setBusy(null);
              }
            }}
            data-testid="pay-next"
          >
            Pay the next {next ? money(next.amount) : ""} now
          </Button>
        )}
        {due.length > 0 && (
          <Button
            variant="ghost"
            className="w-full"
            busy={busy === "collect"}
            onClick={async () => {
              setErr(null);
              setBusy("collect");
              try {
                const r = await fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: a.id.toString() }) });
                const j = await r.json();
                if (!j.ok) throw new Error(j.error);
              } catch (e) {
                setErr(errorMessage(e));
              } finally {
                setBusy(null);
              }
            }}
          >
            Collect due payment now
          </Button>
        )}
      </div>
    </Card>
  );
}
