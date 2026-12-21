"use client";

import { House, Plus, User } from "@phosphor-icons/react";
import { MotionConfig, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useUsora } from "@/hooks/useUsora";
import { Backdrop } from "./art";

/** A phone-sized app: full screen on mobile, a centred column everywhere else. */
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { ready, authenticated } = useUsora();
  const tabs = ready && authenticated && (path === "/" || path === "/me");

  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 480, damping: 32 }}>
      <Backdrop />
      <div id="shell" className="relative mx-auto flex h-dvh w-full max-w-[440px] flex-col overflow-hidden bg-white md:my-[3dvh] md:h-[94dvh] md:max-h-[920px] md:rounded-[36px] md:border-[3px] md:border-ink md:shadow-[9px_10px_0_#000]">
        <main key={path} className="no-bar relative flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
        {tabs && <TabBar path={path} />}
      </div>
    </MotionConfig>
  );
}

function TabBar({ path }: { path: string }) {
  return (
    <nav className="z-10 grid shrink-0 grid-cols-3 items-center border-t-[2.5px] border-ink bg-white px-6 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5">
      <Tab href="/" label="Home" active={path === "/"}>
        <House size={28} weight={path === "/" ? "fill" : "bold"} />
      </Tab>
      <Link
        href="/new"
        aria-label="Send or ask"
        className="pop press -mt-9 grid size-[68px] place-items-center justify-self-center rounded-full bg-tomato"
        data-testid="new-agreement"
      >
        <Plus size={32} weight="bold" />
      </Link>
      <Tab href="/me" label="You" active={path === "/me"}>
        <User size={28} weight={path === "/me" ? "fill" : "bold"} />
      </Tab>
    </nav>
  );
}

function Tab({ href, label, active, children }: { href: string; label: string; active: boolean; children: ReactNode }) {
  return (
    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className="relative grid h-12 w-16 place-items-center justify-self-center rounded-2xl">
      {active && <motion.span layoutId="tab" className="line absolute inset-0 rounded-2xl bg-sun" />}
      <span className="relative">{children}</span>
    </Link>
  );
}
