import { sleep } from "workflow";
import type { Address } from "viem";

/**
 * One durable timer per running plan: sleep until the next payment is due, collect it, repeat until it is
 * repaid. Sleeping costs nothing and survives restarts and deploys. The daily sweep restarts it if it ever dies.
 */
export async function watchLoan(id: string) {
  "use workflow";
  for (;;) {
    const next = await collectStep(id);
    if (next === null) return;
    await sleep(new Date(next));
  }
}

async function collectStep(id: string): Promise<number | null> {
  "use step";
  const { collectOne, nextLook } = await import("@/lib/keeper");
  try {
    return nextLook((await collectOne(BigInt(id))).a);
  } catch (e) {
    console.error(`collecting plan ${id} failed, retrying in 5 minutes`, e);
    return Date.now() + 5 * 60_000;
  }
}

/** Watches a guarantor's payment address, so a transfer from an exchange is picked up after they leave. */
export async function watchGuarantee(id: string, refundTo: Address) {
  "use workflow";
  // Every minute for half an hour, every half hour for a day, then every 6 hours until the 14 days are over.
  for (let i = 0; i < 30 + 48 + 54; i++) {
    if (await settleStep(id, refundTo)) return;
    await sleep(i < 30 ? "1m" : i < 78 ? "30m" : "6h");
  }
}

async function settleStep(id: string, refundTo: Address): Promise<boolean> {
  "use step";
  const { settleGuarantee } = await import("@/lib/keeper");
  try {
    const state = await settleGuarantee(BigInt(id), refundTo);
    return state !== "waiting" && state !== "short";
  } catch (e) {
    console.error(`checking guarantee for plan ${id} failed`, e);
    return false;
  }
}
