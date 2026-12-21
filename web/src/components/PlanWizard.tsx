"use client";

import { Airplane, CalendarBlank, Gift, HandCoins, House, Link as LinkIcon, Lock, Minus, Pizza, Plus, Wallet } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { isAddress, parseEventLogs, zeroAddress, type Address } from "viem";
import { AmountField, Keypad, cleanAmount } from "@/components/Amount";
import { Onboarding } from "@/components/Onboarding";
import { Button, ErrorNote, Loading, TopBar, Working } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";
import { tusdAbi, usoraAbi } from "@/lib/abi";
import { claimKeySlot, installmentAmount, newClaimKey } from "@/lib/agreements";
import { TUSD_ADDRESS, USORA_ADDRESS, publicClient } from "@/lib/chain";
import { INTERVALS, errorMessage, fit, intervalLabel, money, parseMoney } from "@/lib/format";

const BG = { send: ["bg-sun", "bg-sky", "bg-bubble"], ask: ["bg-bubble", "bg-sky", "bg-sun"] };
const NOTES = [
  ["Rent", House],
  ["Trip", Airplane],
  ["Food", Pizza],
  ["Gift", Gift],
] as const;

/** Three quick screens. "send" locks money until it's accepted; "ask" posts a request someone can fund. */
export function PlanWizard({ kind }: { kind: "send" | "ask" }) {
  const ask = kind === "ask";
  const me = useUsora();
  const router = useRouter();

  const [screen, setScreen] = useState(0);
  const [amount, setAmount] = useState("");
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
    return principal === null ? null : principal + (principal * BigInt(preset)) / 100n;
  }, [preset, customRepay, principal]);

  const problem = [
    !principal ? "" : !ask && me.balances && principal > me.balances.usd ? `You have ${money(me.balances.usd)}` : null,
    repay === null ? "How much comes back?" : principal && repay < principal ? `At least ${money(principal)}` : null,
    mode === "link"
      ? null
      : !isAddress(recipient)
        ? "Paste a wallet address"
        : recipient.toLowerCase() === me.address?.toLowerCase()
          ? "That's your own wallet"
          : null,
  ];

  if (!me.ready) return <Loading />;
  if (!me.authenticated) return <Onboarding />;

  async function submit() {
    if (problem.some((p) => p !== null) || !principal || !repay || !me.address) return;
    setErr(null);
    const key = !ask && mode === "link" ? newClaimKey() : null;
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
        c.writeContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "approve", args: [USORA_ADDRESS, allowance + (ask ? repay : principal)] }),
      );
      setStep(1);
      const named = mode === "address" ? (recipient as Address) : zeroAddress;
      const terms = [TUSD_ADDRESS, principal, repay, count, BigInt(interval)] as const;
      const text = note.trim().slice(0, 40);
      const to = { address: USORA_ADDRESS, abi: usoraAbi } as const;
      const hash = await me.runTx((c) =>
        ask
          ? c.writeContract({ ...to, functionName: "request", args: [...terms, named, text] })
          : c.writeContract({ ...to, functionName: "create", args: [...terms, named, key ? key.address : zeroAddress, text] }),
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

  const each = repay ? installmentAmount({ totalRepay: repay, installments: count }, 0) : 0n;

  return (
    <div className={`grid-paper flex min-h-full flex-col transition-colors duration-300 ${BG[kind][screen]}`}>
      <TopBar onBack={screen > 0 ? () => setScreen(screen - 1) : undefined}>
        <div className="flex gap-1.5" role="img" aria-label={`Step ${screen + 1} of 3`}>
          {BG[kind].map((_, i) => (
            <motion.span key={i} animate={{ width: i === screen ? 34 : 14 }} className={`line h-3.5 rounded-full ${i <= screen ? "bg-ink" : "bg-white"}`} />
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
                  <div className="grid grid-cols-5 gap-1.5">
                    {INTERVALS.map((i) => (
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

          {screen === 2 && principal && repay && (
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
              </div>
              <div className="space-y-3">
                <ErrorNote>{err}</ErrorNote>
                {ask && <p className="text-center text-sm font-medium">Payments leave your balance automatically.</p>}
                <Button tone="sun" disabled={problem[2] !== null || !me.address} icon={ask ? <HandCoins size={24} weight="fill" /> : <Lock size={24} weight="fill" />} onClick={submit} data-testid="create">
                  {problem[2] ?? `${ask ? "Ask for" : "Send"} ${money(principal)}`}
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
