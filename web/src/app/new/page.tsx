"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { isAddress, parseEventLogs, zeroAddress, type Address } from "viem";
import { tusdAbi, usoraAbi } from "@/lib/abi";
import { TUSD_ADDRESS, USORA_ADDRESS, publicClient } from "@/lib/chain";
import { installmentAmount, newClaimKey } from "@/lib/agreements";
import { INTERVALS, dateTime, errorMessage, money, parseMoney } from "@/lib/format";
import { useUsora } from "@/hooks/useUsora";
import { Button, Card, ErrorNote, Eyebrow, Spinner, Steps } from "@/components/ui";

const PRESETS = [
  { label: "Same amount", pct: 0 },
  { label: "+5%", pct: 5 },
  { label: "+10%", pct: 10 },
] as const;

export default function NewAgreement() {
  const me = useUsora();
  const router = useRouter();

  const [amount, setAmount] = useState("100");
  const [preset, setPreset] = useState<number | "custom">(0);
  const [customRepay, setCustomRepay] = useState("");
  const [count, setCount] = useState(3);
  const [interval, setIntervalSec] = useState<number>(60);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"link" | "address">("link");
  const [recipient, setRecipient] = useState("");
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);

  const principal = parseMoney(amount);
  const repay = useMemo(() => {
    if (preset === "custom") return parseMoney(customRepay);
    if (principal === null) return null;
    return principal + (principal * BigInt(preset)) / 100n;
  }, [preset, customRepay, principal]);

  const problems: string[] = [];
  if (principal === null || principal <= 0n) problems.push("Enter how much you want to send.");
  else if (me.balances && principal > me.balances.usd) problems.push("That's more than your balance.");
  if (repay === null) problems.push("Enter how much comes back.");
  else if (principal !== null && repay < principal) problems.push("Payback should be at least the amount you send.");
  if (!Number.isInteger(count) || count < 1 || count > 120) problems.push("Choose between 1 and 120 payments.");
  if (mode === "address") {
    if (!isAddress(recipient)) problems.push("Enter a valid wallet address (0x…).");
    else if (me.address && recipient.toLowerCase() === me.address.toLowerCase()) problems.push("You can't send to yourself.");
  }

  const now = Math.floor(Date.now() / 1000);
  const preview =
    repay && count >= 1
      ? Array.from({ length: Math.min(count, 6) }, (_, i) => ({
          i,
          amount: installmentAmount({ totalRepay: repay, installments: count }, i),
          due: now + interval * (i + 1),
        }))
      : [];

  const busy = step >= 0;

  async function submit() {
    if (problems.length || !principal || !repay || !me.address) return;
    setErr(null);
    const key = mode === "link" ? newClaimKey() : null;
    try {
      setStep(0);
      const allowance = (await publicClient.readContract({
        address: TUSD_ADDRESS,
        abi: tusdAbi,
        functionName: "allowance",
        args: [me.address, USORA_ADDRESS],
      })) as bigint;
      // Add to any existing allowance so repayments you owe elsewhere keep working.
      await me.runTx((c) =>
        c.writeContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "approve", args: [USORA_ADDRESS, allowance + principal] }),
      );
      setStep(1);
      const hash = await me.runTx((c) =>
        c.writeContract({
          address: USORA_ADDRESS,
          abi: usoraAbi,
          functionName: "create",
          args: [
            TUSD_ADDRESS,
            principal,
            repay,
            count,
            BigInt(interval),
            mode === "address" ? (recipient as Address) : zeroAddress,
            key ? key.address : zeroAddress,
            note.trim().slice(0, 140),
          ],
        }),
      );
      setStep(2);
      const receipt = await publicClient.getTransactionReceipt({ hash });
      const [created] = parseEventLogs({ abi: usoraAbi, logs: receipt.logs, eventName: "Created" });
      const id = created.args.id;
      if (key) localStorage.setItem(`usora:key:${id}`, key.pk);
      router.push(`/a/${id}?new=1${key ? `#k=${key.pk.slice(2)}` : ""}`);
    } catch (e) {
      setErr(errorMessage(e));
      setStep(-1);
    }
  }

  if (me.ready && !me.authenticated) {
    return (
      <Card className="mx-auto mt-10 max-w-md p-8 text-center">
        <h1 className="display text-3xl">Sign in to send money</h1>
        <p className="mt-2 text-sm text-ink-soft">It takes a few seconds. We set up a wallet for you.</p>
        <Button className="mt-6" onClick={() => me.login()}>
          Sign in
        </Button>
      </Card>
    );
  }

  return (
    <div className="rise grid gap-8 pt-6 lg:grid-cols-[1.2fr_1fr]">
      <div>
        <h1 className="display text-5xl leading-tight">Send money with a payback plan</h1>
        <p className="mt-2 text-ink-soft">The money is held safely until they accept the plan.</p>

        <form
          className="mt-8 space-y-8"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="You send" hint={me.balances ? `Balance ${money(me.balances.usd)}` : undefined}>
            <MoneyInput value={amount} onChange={setAmount} testId="amount" />
          </Field>

          <Field label="They pay back">
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Chip key={p.label} active={preset === p.pct} onClick={() => setPreset(p.pct)}>
                  {p.label}
                  {principal ? <span className="num ml-1 text-ink-faint">{money(principal + (principal * BigInt(p.pct)) / 100n)}</span> : null}
                </Chip>
              ))}
              <Chip active={preset === "custom"} onClick={() => setPreset("custom")}>
                Custom
              </Chip>
            </div>
            {preset === "custom" && (
              <div className="mt-3">
                <MoneyInput value={customRepay} onChange={setCustomRepay} testId="custom-repay" placeholder="Total to be paid back" />
              </div>
            )}
          </Field>

          <div className="grid gap-8 sm:grid-cols-2">
            <Field label="Number of payments">
              <div className="flex items-center gap-2">
                <button type="button" className="size-11 rounded-full ring-1 ring-rule hover:bg-paper-deep" onClick={() => setCount((c) => Math.max(1, c - 1))} aria-label="Fewer payments">
                  −
                </button>
                <input
                  className="num h-11 w-16 rounded-xl bg-card text-center text-lg ring-1 ring-rule focus:ring-forest focus:outline-none"
                  inputMode="numeric"
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value.replace(/\D/g, "")) || 0)}
                  data-testid="count"
                  aria-label="Number of payments"
                />
                <button type="button" className="size-11 rounded-full ring-1 ring-rule hover:bg-paper-deep" onClick={() => setCount((c) => Math.min(120, c + 1))} aria-label="More payments">
                  +
                </button>
              </div>
            </Field>
            <Field label="How often">
              <select
                className="h-11 w-full rounded-xl bg-card px-3 ring-1 ring-rule focus:ring-forest focus:outline-none"
                value={interval}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                data-testid="interval"
              >
                {INTERVALS.map((i) => (
                  <option key={i.seconds} value={i.seconds}>
                    {i.label}
                    {i.demo ? " (demo)" : ""}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="What's it for?" hint="Optional, both of you will see it">
            <input
              className="h-11 w-full rounded-xl bg-card px-4 ring-1 ring-rule focus:ring-forest focus:outline-none"
              maxLength={140}
              placeholder="e.g. Moving deposit"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              data-testid="note"
            />
          </Field>

          <Field label="Who can accept it">
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice active={mode === "link"} onClick={() => setMode("link")} title="Anyone I send the link to" text="Easiest. They sign in with email, Google or a wallet." />
              <Choice active={mode === "address"} onClick={() => setMode("address")} title="A specific wallet" text="Only that wallet address can accept." />
            </div>
            {mode === "address" && (
              <input
                className="mt-3 h-11 w-full rounded-xl bg-card px-4 font-mono text-sm ring-1 ring-rule focus:ring-forest focus:outline-none"
                placeholder="0x…"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value.trim())}
                data-testid="recipient"
              />
            )}
          </Field>
        </form>
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <Card className="p-6">
          <Eyebrow>Summary</Eyebrow>
          {principal && repay ? (
            <>
              <p className="mt-3 text-lg leading-snug" data-testid="summary">
                You send <b className="num">{money(principal)}</b> now. They pay back{" "}
                <b className="num">{money(repay)}</b> in {count} payment{count > 1 ? "s" : ""} of about{" "}
                <b className="num">{money(installmentAmount({ totalRepay: repay, installments: Math.max(count, 1) }, 0))}</b>,{" "}
                {INTERVALS.find((i) => i.seconds === interval)?.label.toLowerCase()}, starting{" "}
                {INTERVALS.find((i) => i.seconds === interval)?.short} after they accept.
              </p>
              {repay > principal && (
                <p className="mt-2 text-sm text-forest num">You earn {money(repay - principal)}.</p>
              )}
              <div className="mt-5 space-y-2 text-sm">
                {preview.map((r) => (
                  <div key={r.i} className="flex items-baseline">
                    <span className="w-6 text-ink-faint num">{r.i + 1}</span>
                    <span className="text-ink-soft">{dateTime(r.due)}</span>
                    <span className="leader" />
                    <span className="num">{money(r.amount)}</span>
                  </div>
                ))}
                {count > preview.length && <div className="text-ink-faint">…and {count - preview.length} more</div>}
                <div className="pt-1 text-xs text-ink-faint">Dates are estimates. The schedule starts when they accept.</div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-ink-soft">Fill in the amounts to see the plan.</p>
          )}

          <div className="mt-6 space-y-3">
            {problems.length > 0 && !busy && <p className="text-sm text-ink-soft">{problems[0]}</p>}
            <ErrorNote>{err}</ErrorNote>
            {busy ? (
              <Steps steps={["Authorizing the amount", "Locking it in the agreement", "Preparing your link"]} current={step} />
            ) : (
              <Button className="w-full py-3 text-base" disabled={problems.length > 0 || !me.address} onClick={submit} data-testid="create">
                {me.address ? `Send ${principal ? money(principal) : ""} with this plan` : <><Spinner /> Setting up your wallet</>}
              </Button>
            )}
          </div>
        </Card>
      </aside>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <label className="text-sm font-semibold">{label}</label>
        {hint && <span className="text-xs text-ink-faint">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function MoneyInput({ value, onChange, testId, placeholder }: { value: string; onChange: (v: string) => void; testId: string; placeholder?: string }) {
  return (
    <div className="flex h-16 items-center rounded-2xl bg-card px-5 ring-1 ring-rule focus-within:ring-2 focus-within:ring-forest">
      <span className="display text-3xl text-ink-faint">$</span>
      <input
        className="display num ml-2 w-full bg-transparent text-4xl outline-none placeholder:text-ink-faint/50"
        inputMode="decimal"
        value={value}
        placeholder={placeholder ?? "0"}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
        data-testid={testId}
        aria-label={placeholder ?? "Amount in dollars"}
      />
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-4 py-2 text-sm transition-colors ${active ? "bg-ink text-paper" : "bg-card ring-1 ring-rule hover:ring-ink-faint"}`}
    >
      {children}
    </button>
  );
}

function Choice({ active, onClick, title, text }: { active: boolean; onClick: () => void; title: string; text: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-2xl p-4 text-left transition-colors ${active ? "bg-forest-soft ring-2 ring-forest" : "bg-card ring-1 ring-rule hover:ring-ink-faint"}`}
    >
      <div className="text-sm font-semibold">{title}</div>
      <div className="mt-1 text-xs text-ink-soft">{text}</div>
    </button>
  );
}
