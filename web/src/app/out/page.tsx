"use client";

import { ArrowSquareOut, ClipboardText, PaperPlaneTilt, Wallet } from "@phosphor-icons/react";
import { useConnectWallet } from "@privy-io/react-auth";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { formatUnits, isAddress, zeroAddress, type Address, type Hash } from "viem";
import { AmountField, Keypad } from "@/components/Amount";
import { CrownArt } from "@/components/art";
import { useMyAgreements } from "@/components/Home";
import { Onboarding } from "@/components/Onboarding";
import { Button, Confetti, ErrorNote, Loading, TopBar, Working } from "@/components/ui";
import { useUsora } from "@/hooks/useUsora";
import { tusdAbi } from "@/lib/abi";
import { REAL_MONEY, TOKEN, USORA_ADDRESS, explorer } from "@/lib/chain";
import { errorMessage, money, parseMoney, shortAddr } from "@/lib/format";

// Money sent to any of these would be lost.
const DEAD_ENDS = [zeroAddress, TOKEN.address, USORA_ADDRESS].map((a) => a.toLowerCase());

/** Send your balance to any other wallet. */
export default function MoveOut() {
  const me = useUsora();
  const mine = useMyAgreements(me.address);
  const [screen, setScreen] = useState(0);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Hash | null>(null);
  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => setTo(wallet.address),
  });

  if (!me.ready) return <Loading />;
  if (!me.authenticated) return <Onboarding />;

  const value = parseMoney(amount);
  const tooMuch = !!value && !!me.balances && value > me.balances.usd;
  const owed = (mine.data ?? [])
    .filter((i) => i.role === "borrower" && i.a.status === "Active")
    .reduce((s, { a }) => s + a.totalRepay - a.repaid, 0n);
  const low = to.toLowerCase();
  const badTo = !to
    ? "Add a wallet address"
    : !isAddress(to)
      ? "Check the address"
      : low === me.address?.toLowerCase()
        ? "That’s this wallet"
        : DEAD_ENDS.includes(low)
          ? "Money would be lost there"
          : null;

  async function send() {
    if (!value || tooMuch || badTo) return;
    setErr(null);
    setBusy(true);
    try {
      setSent(
        await me.runTx((c) =>
          c.writeContract({ address: TOKEN.address, abi: tusdAbi, functionName: "transfer", args: [to as Address, value] }),
        ),
      );
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (sent && value)
    return (
      <div className="grid-paper flex min-h-full flex-col bg-leaf px-5 pb-6 text-center">
        <div className="flex flex-1 flex-col items-center justify-center">
          <CrownArt className="w-56" />
          <h1 className="chunk mt-3 text-[2.2rem]" data-testid="sent">
            {money(value)} sent
          </h1>
          <p className="mt-2 text-lg font-medium">To {shortAddr(to)}</p>
        </div>
        <div className="space-y-3.5">
          <a href={explorer.tx(sent)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 py-2 font-semibold underline underline-offset-4">
            <ArrowSquareOut size={22} weight="bold" /> See it on Base
          </a>
          <Link href="/" className="pop press flex min-h-[58px] items-center justify-center rounded-[20px] bg-sun text-lg font-bold">
            Done
          </Link>
        </div>
        <Confetti />
      </div>
    );

  return (
    <div className={`grid-paper flex min-h-full flex-col transition-colors duration-300 ${screen ? "bg-sun" : "bg-leaf"}`}>
      <TopBar onBack={screen ? () => setScreen(0) : undefined}>
        <h1 className="chunk text-xl">Move out</h1>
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
          {screen === 0 ? (
            <>
              <AmountField
                value={amount}
                onChange={setAmount}
                onEnter={() => value && !tooMuch && setScreen(1)}
                hint={tooMuch ? `You have ${money(me.balances!.usd)}` : owed > 0n ? `You still owe ${money(owed)}` : null}
              />
              <button
                type="button"
                disabled={!me.balances?.usd}
                onClick={() => setAmount(formatUnits(me.balances!.usd, TOKEN.decimals))}
                className="line mx-auto mb-3 rounded-full bg-white px-5 py-2 font-bold"
                data-testid="all"
              >
                All of it
              </button>
              <Keypad value={amount} onChange={setAmount} />
              <Button className="mt-5" disabled={!value || tooMuch} onClick={() => setScreen(1)} data-testid="next-1">
                Next
              </Button>
            </>
          ) : (
            <>
              <div className="flex flex-1 flex-col justify-center gap-3.5 py-5">
                <p className="chunk pb-3 text-center text-4xl">{value && money(value)}</p>
                <div className="relative">
                  <input
                    autoFocus
                    placeholder="0x…"
                    aria-label="Wallet address to send to"
                    autoComplete="off"
                    spellCheck={false}
                    value={to}
                    onChange={(e) => setTo(e.target.value.trim())}
                    className="line h-[60px] w-full rounded-[20px] bg-white pl-4 pr-16 text-base font-medium placeholder:text-neutral-500"
                    data-testid="to"
                  />
                  <button
                    type="button"
                    aria-label="Paste"
                    title="Paste"
                    onClick={() => navigator.clipboard.readText().then((t) => setTo(t.trim())).catch(() => {})}
                    className="absolute inset-y-0 right-1 grid w-14 place-items-center"
                  >
                    <ClipboardText size={26} weight="fill" />
                  </button>
                </div>
                <Button tone="white" icon={<Wallet size={24} weight="fill" />} onClick={() => connectWallet()} data-testid="own-wallet">
                  Pick my own wallet
                </Button>
                <p className="pt-2 text-center text-sm font-medium">{REAL_MONEY ? "USDC on Base. Check that the other side accepts USDC on Base." : "Test dollars on Base Sepolia. Don’t send them to an exchange."}</p>
              </div>
              <div className="space-y-3">
                <ErrorNote>{err}</ErrorNote>
                <Button tone="tomato" disabled={!!badTo || !value || tooMuch} icon={<PaperPlaneTilt size={24} weight="fill" />} onClick={send} data-testid="send-out">
                  {badTo ?? `Send ${money(value!)}`}
                </Button>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
      {busy && <Working steps={["Sending it over"]} current={0} />}
    </div>
  );
}
