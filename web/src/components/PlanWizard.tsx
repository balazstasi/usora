"use client";

import { Airplane, CalendarBlank, Gift, HandCoins, House, Link as LinkIcon, Lock, Minus, Pizza, Plus, ShieldCheck, Timer, Vault, Wallet } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { isAddress, parseEventLogs, zeroAddress, type Address } from "viem";
import { AmountField, Keypad, cleanAmount } from "@/components/Amount";
import { useNameField } from "@/components/NameField";
import { Onboarding } from "@/components/Onboarding";
import { Button, ErrorNote, Loading, TopBar, Working } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";
import { usoraAbi } from "@/lib/abi";
import { claimKeySlot, graceOf, installmentAmount, maxOwed, newClaimKey } from "@/lib/agreements";
import { REAL_MONEY, USORA_ADDRESS, publicClient } from "@/lib/chain";
import { PLAN_INTERVALS, duration, errorMessage, fit, intervalLabel, money, parseMoney } from "@/lib/format";

const BG = { send: ["bg-sun", "bg-sky", "bg-leaf", "bg-bubble"], ask: ["bg-bubble", "bg-sky", "bg-leaf", "bg-sun"] };
const NOTES = [
  ["Rent", House],
  ["Trip", Airplane],
  ["Food", Pizza],
  ["Gift", Gift],
] as const;

/** Four quick screens. "send" locks money until it's accepted; "ask" posts a request someone can fund. */
export function PlanWizard({ kind }: { kind: "send" | "ask" }) {
  const ask = kind === "ask";
  const me = useUsora();
  const router = useRouter();
  const myName = useNameField();

  const [screen, setScreen] = useState(0);
  const [amount, setAmount] = useState("");
  const [preset, setPreset] = useState<number | "custom">(0);
  const [customRepay, setCustomRepay] = useState("");
  const [count, setCount] = useState(3);
  const [interval, setIntervalSec] = useState<number>(REAL_MONEY ? 2_592_000 : 60);
  // Percentages: the deposit and guarantee of the total, the late fee of one payment.
  const [depositPct, setDepositPct] = useState(0);
  const [guaranteePct, setGuaranteePct] = useState(0);
  const [feePct, setFeePct] = useState(0);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"link" | "address">("link");
  const [recipient, setRecipient] = useState("");
  const [step, setStep] = useState(-1);
  const [err, setErr] = useState<string | null>(null);

  const principal = parseMoney(amount);
  const repay = useMemo(() => {
    if (preset === "custom") return parseMoney(customRepay);
    return principal === null ? null : principal + (principal * BigInt(preset)) / 100n;
  }, [preset, customRepay, principal]);

  const each = repay ? installmentAmount({ totalRepay: repay, installments: count }, 0) : 0n;
  const deposit = ((repay ?? 0n) * BigInt(depositPct)) / 100n;
  const guarantee = ((repay ?? 0n) * BigInt(guaranteePct)) / 100n;
  const lateFee = (each * BigInt(feePct)) / 100n;
  const locked = deposit + guarantee;

  const problem = [
    !principal ? "" : !ask && me.balances && principal > me.balances.usd ? `You have ${money(me.balances.usd)}` : null,
    repay === null ? "How much comes back?" : principal && repay < principal ? `At least ${money(principal)}` : null,
    ask && me.balances && deposit > me.balances.usd ? `You have ${money(me.balances.usd)} to lock` : null,
    mode === "link"
      ? null
      : !isAddress(recipient)
        ? "Paste a wallet address"
        : recipient.toLowerCase() === me.address?.toLowerCase()
          ? "That's your own wallet"
          : null,
    myName.problem,
  ];

  if (!me.ready) return <Loading />;
  if (!me.authenticated) return <Onboarding />;

  async function submit() {
    if (problem.some((p) => p !== null) || !principal || !repay || !me.address) return;
    setErr(null);
    const key = !ask && mode === "link" ? newClaimKey() : null;
    try {
      setStep(0);
      await myName.submit();
      // A request locks the deposit now and authorises everything the plan could ever cost.
      await me.authorise(ask ? deposit + maxOwed({ totalRepay: repay, lateFee, installments: count }) : principal);
      setStep(1);
      const named = mode === "address" ? (recipient as Address) : zeroAddress;
      const terms = { principal, totalRepay: repay, installments: count, interval: BigInt(interval), deposit, guarantee, lateFee };
      const text = note.trim().slice(0, 40);
      const to = { address: USORA_ADDRESS, abi: usoraAbi } as const;
      const hash = await me.runTx((c) =>
        ask
          ? c.writeContract({ ...to, functionName: "request", args: [terms, named, text] })
          : c.writeContract({ ...to, functionName: "create", args: [terms, named, key ? key.address : zeroAddress, text] }),
      );
      setStep(2);
      const receipt = await publicClient.getTransactionReceipt({ hash });
      const [created] = parseEventLogs({ abi: usoraAbi, logs: receipt.logs, eventName: ["Created", "Requested"] });
      const id = created.args.id;
      if (key) localStorage.setItem(claimKeySlot(id), key.pk);
      router.push(`/a/${id}?new=1${key ? `#k=${key.pk.slice(2)}` : ""}`);
    } catch (e) {
      setErr(errorMessage(e));
      setStep(-1);
    }
  }

  return (
    <div className={`grid-paper flex min-h-full flex-col transition-colors duration-300 ${BG[kind][screen]}`}>
      <TopBar onBack={screen > 0 ? () => setScreen(screen - 1) : undefined}>
        <div className="flex gap-1.5" role="img" aria-label={`Step ${screen + 1} of ${BG[kind].length}`}>
          {BG[kind].map((_, i) => (
            <motion.span key={i} animate={{ width: i === screen ? 30 : 14 }} className={`line h-3.5 rounded-full ${i <= screen ? "bg-ink" : "bg-white"}`} />
          ))}
        </div>
      </TopBar>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={screen}
          initial={{ x: 60, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: -60, opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="flex flex-1 flex-col px-5 pb-[max(24px,env(safe-area-inset-bottom))]"
        >
          {screen === 0 && (
            <>
              <nav className="line mx-auto grid w-60 grid-cols-2 rounded-full bg-white p-1 text-center font-bold" aria-label="Send or ask">
                {(["send", "ask"] as const).map((k) => (
                  <Link
                    key={k}
                    href={k === "ask" ? "/ask" : "/new"}
                    replace
                    aria-current={kind === k ? "page" : undefined}
                    className={`rounded-full py-2 ${kind === k ? "bg-ink text-white" : ""}`}
                    data-testid={`kind-${k}`}
                  >
                    {k === "ask" ? "Ask" : "Send"}
                  </Link>
                ))}
              </nav>
              <h1 className="sr-only">{ask ? "How much do you need?" : "How much do you want to send?"}</h1>
              <AmountField value={amount} onChange={setAmount} onEnter={() => problem[0] === null && setScreen(1)} hint={problem[0]} />
              <Keypad value={amount} onChange={setAmount} />
              <Button tone="tomato" className="mt-5" disabled={problem[0] !== null} onClick={() => setScreen(1)} data-testid="next-1">
                Next
              </Button>
            </>
          )}

          {screen === 1 && (
            <>
              <h1 className="chunk pt-2 text-center text-2xl">Payback plan</h1>
              <div className="flex flex-1 flex-col justify-center gap-[clamp(14px,3vh,28px)] py-4">
                <Group label="Total back">
                  <div className="grid grid-cols-4 gap-2">
                    {[0, 5, 10].map((p) => (
                      <Pick key={p} on={preset === p} onClick={() => setPreset(p)}>
                        {p ? `+${p}%` : "Same"}
                      </Pick>
                    ))}
                    <Pick on={preset === "custom"} onClick={() => setPreset("custom")}>
                      Other
                    </Pick>
                  </div>
                  {preset === "custom" && (
                    <input
                      autoFocus
                      inputMode="decimal"
                      placeholder={principal ? money(principal) : "$0"}
                      aria-label="Total paid back"
                      value={customRepay}
                      onChange={(e) => setCustomRepay(cleanAmount(e.target.value))}
                      className="line chunk mt-3 h-14 w-full rounded-2xl bg-white text-center text-2xl"
                      data-testid="custom-repay"
                    />
                  )}
                </Group>

                <Group label="Payments">
                  <div className="flex items-center justify-between gap-3">
                    <Round label="Fewer payments" onClick={() => setCount(Math.max(1, count - 1))}>
                      <Minus size={24} weight="bold" />
                    </Round>
                    <input
                      inputMode="numeric"
                      aria-label="Number of payments"
                      value={count}
                      onChange={(e) => setCount(Math.min(120, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))}
                      className="chunk w-28 bg-transparent text-center text-5xl"
                      data-testid="count"
                    />
                    <Round label="More payments" onClick={() => setCount(Math.min(120, count + 1))}>
                      <Plus size={24} weight="bold" />
                    </Round>
                  </div>
                </Group>

                <Group label="Every">
                  <div className="grid auto-cols-fr grid-flow-col gap-1.5">
                    {PLAN_INTERVALS.map((i) => (
                      <Pick key={i.seconds} on={interval === i.seconds} onClick={() => setIntervalSec(i.seconds)} testId={`interval-${i.seconds}`}>
                        <span className="text-[13px]">{i.chip}</span>
                      </Pick>
                    ))}
                  </div>
                </Group>
              </div>
              <Button tone="sun" disabled={problem[1] !== null} onClick={() => setScreen(2)} data-testid="next-2">
                {problem[1] ?? `${count} × ${money(each)}`}
              </Button>
            </>
          )}

          {screen === 2 && (
            <>
              <h1 className="chunk pt-2 text-center text-2xl">{ask ? "Make a yes easier" : "Play it safe"}</h1>
              <div className="flex flex-1 flex-col justify-center gap-3.5 py-4">
                <Safety
                  id="deposit"
                  tone="bg-sun"
                  icon={<Vault size={26} weight="fill" />}
                  title="Deposit"
                  text={ask ? "Lock your own money. You get it back at the end." : "They lock their own money first."}
                  amount={deposit}
                  options={[0, 25, 50, 100]}
                  value={depositPct}
                  onChange={setDepositPct}
                />
                <Safety
                  id="guarantor"
                  tone="bg-sky"
                  icon={<ShieldCheck size={26} weight="fill" />}
                  title="Guarantor"
                  text={ask ? "A friend locks money for you. No account needed." : "Someone locks money for them."}
                  amount={guarantee}
                  options={[0, 25, 50, 100]}
                  value={guaranteePct}
                  onChange={setGuaranteePct}
                />
                <Safety
                  id="fee"
                  tone="bg-tomato"
                  icon={<Timer size={26} weight="fill" />}
                  title="Late fee"
                  text={`Extra once a payment is ${duration(graceOf(interval))} late.`}
                  amount={lateFee}
                  options={[0, 5, 10, 20]}
                  value={feePct}
                  onChange={setFeePct}
                />
              </div>
              <p className="pb-3 text-center text-sm font-semibold" data-testid="safety-hint">
                {locked > 0n && repay ? `${money(locked < repay ? locked : repay)} of ${money(repay)} is covered.` : "With nothing locked, it’s just a promise."}
              </p>
              <Button tone="sun" disabled={problem[2] !== null} onClick={() => setScreen(3)} data-testid="next-3">
                {problem[2] ?? (locked + lateFee > 0n ? "Next" : "Skip")}
              </Button>
            </>
          )}

          {screen === 3 && principal && repay && (
            <>
              <div className="pop mt-2 rounded-[26px] bg-white" data-testid="summary">
                <div className="grid grid-cols-2 text-center">
                  <div className="border-r-[2.5px] border-dashed border-ink py-5">
                    <p className="font-semibold">{ask ? "You get" : "Goes out"}</p>
                    <p className="chunk mt-1" style={{ fontSize: fit(money(principal), 142, 27) }}>{money(principal)}</p>
                  </div>
                  <div className="py-5">
                    <p className="font-semibold">{ask ? "You pay back" : "Comes back"}</p>
                    <p className="chunk mt-1" style={{ fontSize: fit(money(repay), 142, 27) }}>{money(repay)}</p>
                  </div>
                </div>
                {locked + lateFee > 0n && (
                  <dl className="space-y-1 border-t-[2.5px] border-ink px-5 py-3 text-sm font-medium" data-testid="security">
                    {deposit > 0n && <Line k={ask ? "You lock now" : "They lock"} v={money(deposit)} />}
                    {guarantee > 0n && <Line k="A guarantor locks" v={money(guarantee)} />}
                    {lateFee > 0n && <Line k="Fee per late payment" v={money(lateFee)} />}
                  </dl>
                )}
                <p className="flex items-center justify-center gap-2 rounded-b-[23px] border-t-[2.5px] border-ink bg-sun py-3 font-semibold">
                  <CalendarBlank size={22} weight="fill" />
                  {count} × {money(each)}, {intervalLabel(interval)}
                </p>
              </div>

              <div className="flex flex-1 flex-col justify-center gap-6 py-6">
                <Group label="What for?">
                  <div className="mb-2.5 grid grid-cols-4 gap-2">
                    {NOTES.map(([n, Icon]) => (
                      <Pick key={n} on={note === n} onClick={() => setNote(note === n ? "" : n)} label={n}>
                        <Icon size={26} weight="fill" />
                      </Pick>
                    ))}
                  </div>
                  <input
                    maxLength={40}
                    placeholder="Or type it"
                    aria-label="What is it for?"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="line h-14 w-full rounded-2xl bg-white px-4 text-base font-medium placeholder:text-neutral-500"
                    data-testid="note"
                  />
                </Group>
                <Group label={ask ? "Who do you ask?" : "Who gets it?"}>
                  <div className="grid grid-cols-2 gap-2">
                    <Pick on={mode === "link"} onClick={() => setMode("link")}>
                      <LinkIcon size={22} weight="bold" /> Share a link
                    </Pick>
                    <Pick on={mode === "address"} onClick={() => setMode("address")}>
                      <Wallet size={22} weight="fill" /> One wallet
                    </Pick>
                  </div>
                  {mode === "address" && (
                    <input
                      autoFocus
                      placeholder="0x…"
                      aria-label="Wallet address"
                      value={recipient}
                      onChange={(e) => setRecipient(e.target.value.trim())}
                      className="line mt-2.5 h-14 w-full rounded-2xl bg-white px-4 text-base font-medium placeholder:text-neutral-500"
                      data-testid="recipient"
                    />
                  )}
                </Group>
                {myName.field}
              </div>
              <div className="space-y-3">
                <ErrorNote>{err}</ErrorNote>
                {ask && <p className="text-center text-sm font-medium">Payments leave your balance automatically.</p>}
                <Button tone="sun" disabled={!!(problem[3] ?? problem[4]) || !me.address} icon={ask ? <HandCoins size={24} weight="fill" /> : <Lock size={24} weight="fill" />} onClick={submit} data-testid="create">
                  {problem[3] ?? problem[4] ?? `${ask ? "Ask for" : "Send"} ${money(principal)}`}
                </Button>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
      {step >= 0 && <Working steps={["Getting it ready", ask ? "Making your promise" : "Locking it in", "Making your link"]} current={step} />}
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2.5 text-lg font-bold">{label}</p>
      {children}
    </div>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{k}</dt>
      <dd className="font-bold">{v}</dd>
    </div>
  );
}

function Safety(p: {
  id: string;
  tone: string;
  icon: ReactNode;
  title: string;
  text: string;
  amount: bigint;
  options: number[];
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div role="group" aria-label={p.title} className="pop rounded-[24px] bg-white p-3.5">
      <div className="flex items-center gap-3">
        <span className={`line grid size-12 shrink-0 place-items-center rounded-2xl ${p.tone}`}>{p.icon}</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline justify-between gap-2 font-bold">
            {p.title}
            {p.amount > 0n && <span className="chunk text-[17px]">{money(p.amount)}</span>}
          </p>
          <p className="text-sm leading-snug">{p.text}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {p.options.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => p.onChange(o)}
            aria-pressed={p.value === o}
            data-testid={`${p.id}-${o}`}
            className={`line h-11 rounded-xl text-sm font-bold ${p.value === o ? "bg-ink text-white" : "bg-white"}`}
          >
            {o ? `${o}%` : "None"}
          </button>
        ))}
      </div>
    </div>
  );
}

function Pick({ on, onClick, children, label, testId }: { on: boolean; onClick: () => void; children: ReactNode; label?: string; testId?: string }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      data-testid={testId}
      className={`line flex h-14 items-center justify-center gap-2 rounded-2xl font-bold transition-colors duration-100 ${on ? "bg-ink text-white" : "bg-white"}`}
    >
      {children}
    </motion.button>
  );
}

function Round({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="pop press grid size-[60px] place-items-center rounded-full bg-white">
      {children}
    </button>
  );
}
