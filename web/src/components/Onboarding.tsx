"use client";

import { Lightning, SignIn } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useUsora } from "@/hooks/useUsora";
import { REAL_MONEY } from "@/lib/chain";
import { errorMessage } from "@/lib/format";
import { AcceptArt, CoinFace, HeroArt, ReturnArt, SendArt } from "./art";
import { Button, ErrorNote } from "./ui";

const SLIDES = [
  { bg: "bg-sky", title: "Send money", text: "Pick how it comes back.", Art: SendArt },
  { bg: "bg-bubble", title: "They say yes", text: "No yes, no money.", Art: AcceptArt },
  { bg: "bg-leaf", title: "It comes back", text: "Payment by payment, on its own.", Art: ReturnArt },
] as const;
const LAST = SLIDES.length;
const SEEN = "usora:onboarded";

export function Onboarding() {
  const [[page, dir], setPage] = useState<[number, number]>([0, 1]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after mount
    if (localStorage.getItem(SEEN)) setPage([LAST, 1]);
  }, []);

  const go = (to: number) => {
    const next = Math.max(0, Math.min(LAST, to));
    if (next === LAST) localStorage.setItem(SEEN, "1");
    setPage([next, to > page ? 1 : -1]);
  };

  return (
    <div className="relative flex-1 overflow-hidden">
      <AnimatePresence initial={false} custom={dir}>
        <motion.section
          key={page}
          custom={dir}
          variants={{ in: (d: number) => ({ x: `${d * 100}%` }), out: (d: number) => ({ x: `${d * -100}%` }) }}
          initial="in"
          animate={{ x: 0 }}
          exit="out"
          transition={{ type: "spring", stiffness: 320, damping: 34 }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.25}
          onDragEnd={(_, i) => {
            if (i.offset.x < -60) go(page + 1);
            else if (i.offset.x > 60) go(page - 1);
          }}
          className={`grid-paper absolute inset-0 flex touch-pan-y flex-col ${page < LAST ? SLIDES[page].bg : "bg-sun"}`}
        >
          {page < LAST ? <Slide {...SLIDES[page]} onSkip={() => go(LAST)} /> : <Welcome />}
        </motion.section>
      </AnimatePresence>

      {page < LAST && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between p-6 pb-[max(24px,env(safe-area-inset-bottom))]">
          <div className="flex gap-2">
            {[...SLIDES, null].map((_, i) => (
              <button key={i} type="button" onClick={() => go(i)} aria-label={`Slide ${i + 1}`} aria-current={i === page} className="py-3">
                <motion.span animate={{ width: i === page ? 34 : 14 }} className={`line block h-3.5 rounded-full ${i === page ? "bg-sun" : "bg-white"}`} />
              </button>
            ))}
          </div>
          <Button className="!w-auto px-9" onClick={() => go(page + 1)} data-testid="onboarding-next">
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

function Slide({ title, text, Art, onSkip }: (typeof SLIDES)[number] & { onSkip: () => void }) {
  return (
    <>
      <button type="button" onClick={onSkip} className="z-10 m-3 self-end rounded-full px-4 py-3 font-semibold" data-testid="onboarding-skip">
        Skip
      </button>
      <div className="flex min-h-0 flex-1 items-center justify-center px-6">
        <Art className="max-h-full w-full max-w-[350px]" />
      </div>
      <div className="line mx-5 mb-[112px] mt-4 rounded-[26px] bg-white px-6 py-6">
        <h1 className="chunk text-[clamp(1.6rem,8vw,2.1rem)]">{title}</h1>
        <p className="mt-2 text-lg">{text}</p>
      </div>
    </>
  );
}

function Welcome() {
  return (
    <>
      <div className="flex min-h-0 flex-1 items-center justify-center px-6 pt-8">
        <HeroArt className="max-h-full w-full max-w-[360px]" />
      </div>
      <div className="px-6 pb-[max(28px,env(safe-area-inset-bottom))] pt-4">
        <h1 className="chunk text-center text-[3.6rem]">usora</h1>
        <p className="mb-6 mt-1 text-center text-lg font-medium">Lend fast. Get it back.</p>
        <SignInButtons />
      </div>
    </>
  );
}

export function SignInButtons({ tone = "tomato" }: { tone?: "tomato" | "sun" }) {
  const me = useUsora();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-3.5">
      <ErrorNote>{err}</ErrorNote>
      <Button
        tone={tone}
        onClick={() => me.login()}
        disabled={!me.ready}
        icon={<SignIn size={24} weight="bold" />}
        data-testid="get-started"
      >
        Sign in or connect wallet
      </Button>
      {/* A guest wallet lives in this browser only, so it is no place for real money. */}
      {!REAL_MONEY && (
        <>
          <Button
            tone="white"
            busy={busy}
            disabled={!me.ready}
            icon={<Lightning size={24} weight="fill" />}
            onClick={async () => {
              setErr(null);
              setBusy(true);
              try {
                await me.loginAsGuest();
              } catch (e) {
                setErr(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
            data-testid="try-guest"
          >
            Try as guest
          </Button>
          <p className="flex items-center justify-center gap-2 pt-1 text-sm font-medium">
            <CoinFace className="size-5" /> Play money only
          </p>
        </>
      )}
    </div>
  );
}
