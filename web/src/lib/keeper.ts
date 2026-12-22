import type { Address, Hash } from "viem";
import { getHookByToken, start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { watchGuarantee, watchLoan } from "@/workflows/keeper";
import { tusdAbi, usoraAbi } from "./abi";
import { dueCount, fetchAgreement, fetchAgreements, graceEnds, needsGuarantor, reminderLead, type Agreement } from "./agreements";
import { TOKEN, USORA_ADDRESS, publicClient } from "./chain";
import { notify, takeUnsent } from "./notify";
import { relayer, send } from "./relayer";

const usora = { address: USORA_ADDRESS, abi: usoraAbi } as const;
const PAGE = 200;
const BATCH = 20;

async function mined(hash: Hash) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`Keeper transaction ${hash} failed`);
  return hash;
}

const collectMany = async (ids: readonly bigint[]) =>
  mined(await send(() => relayer().writeContract({ ...usora, functionName: "collectMany", args: [ids] })));

/** Collect whatever is due on one agreement and tell both people. Only sends a transaction when it would change something. */
export async function collectOne(id: bigint) {
  const due = await publicClient.readContract({ ...usora, functionName: "isCollectable", args: [id] });
  const tx = due ? await collectMany([id]) : null;
  const a = await fetchAgreement(id);
  await notify(a);
  return { a, tx };
}

/** When to look at a running plan again (ms), or null when it is over. */
export function nextLook(a: Agreement, nowMs = Date.now()): number | null {
  if (a.status !== "Active") return null;
  const now = Math.floor(nowMs / 1000);
  const due = a.acceptedAt + a.interval * (a.paidCount + 1);
  const soonest = now + 10;
  if (dueCount(a, now) <= a.paidCount) {
    const remind = due - reminderLead(a.interval);
    return Math.max((now < remind ? remind : due) + 2, soonest) * 1000;
  }
  // Overdue and the borrower can't pay: try often at first, then settle down to every 6 hours.
  const retry = now + Math.min(6 * 3600, Math.max(60, Math.floor((now - due) / 4)));
  const grace = graceEnds(a);
  return Math.max(grace && grace > now ? Math.min(grace + 2, retry) : retry, soonest) * 1000;
}

/** Make sure a durable timer is running for this plan. Starting it twice is a no-op. */
export async function watch(a: Agreement) {
  if (a.status !== "Active") return;
  const token = `loan:${USORA_ADDRESS}:${a.id}`;
  await startOnce(token, () => start(watchLoan, [a.id.toString()], { hook: { token } }));
}

async function startOnce(token: string, run: () => Promise<unknown>) {
  try {
    await run();
    return true;
  } catch (e) {
    if (!HookConflictError.is(e)) throw new Error(`Could not start ${token}`, { cause: e });
    return false;
  }
}

/** The safety net: collect everything that is due, refund expired offers, restart any missing timer, send missed emails. */
export async function sweep() {
  const count = await publicClient.readContract({ ...usora, functionName: "count" });
  const collected: string[] = [];
  const txs: Hash[] = [];
  const errors: string[] = [];
  let active = 0;
  const unsent = new Set(await takeUnsent().catch(() => []));
  for (let from = 0n; from < count; from += BigInt(PAGE)) {
    const to = from + BigInt(PAGE) < count ? from + BigInt(PAGE) : count;
    const ids = await publicClient.readContract({ ...usora, functionName: "collectableIds", args: [from, to] });
    for (let i = 0; i < ids.length; i += BATCH) {
      const batch = ids.slice(i, i + BATCH);
      try {
        txs.push(await collectMany(batch));
        collected.push(...batch.map(String));
      } catch (e) {
        errors.push(String(e).slice(0, 200)); // keep going: one bad batch must not stop the rest
      }
    }
    const all = await fetchAgreements(Array.from({ length: Number(to - from) }, (_, i) => from + BigInt(i)));
    const running = all.filter((a) => a.status === "Active");
    active += running.length;
    for (const r of await Promise.allSettled(running.map(watch))) if (r.status === "rejected") errors.push(String(r.reason).slice(0, 200));
    // Last, because it matters least if time runs out.
    for (const a of all) if (a.status === "Active" || unsent.has(a.id) || collected.includes(a.id.toString())) await notify(a);
  }
  return { scanned: Number(count), active, collected, txs, errors };
}

// ---------------------------------------------------------------- guarantees sent to a payment address

export type GuaranteeState = "waiting" | "short" | "locked" | "refunded" | "closed";

const DUST = 10_000n; // a cent: not worth the gas to send back

/** Look at a guarantor's payment address and lock in (or send back) whatever arrived there. */
export async function settleGuarantee(id: bigint, refundTo: Address): Promise<GuaranteeState> {
  const [a, vault] = await Promise.all([
    fetchAgreement(id),
    publicClient.readContract({ ...usora, functionName: "guaranteeAddress", args: [id, refundTo] }),
  ]);
  const balance = await publicClient.readContract({ address: TOKEN.address, abi: tusdAbi, functionName: "balanceOf", args: [vault] });
  const open = needsGuarantor(a);
  if (balance < DUST) {
    if (open) return "waiting";
    return a.guarantor.toLowerCase() === refundTo.toLowerCase() ? "locked" : "closed";
  }
  if (open && balance < a.guarantee) return "short";
  await mined(await send(() => relayer().writeContract({ ...usora, functionName: "guarantee", args: [id, refundTo] })));
  return open ? "locked" : "refunded";
}

const WATCHERS_PER_LOAN = 5;

/** Keep checking a payment address after the guarantor closes the page. Limited per loan. */
export async function watchPayment(id: bigint, refundTo: Address) {
  const mine = refundTo.toLowerCase();
  for (let slot = 0; slot < WATCHERS_PER_LOAN; slot++) {
    const token = `guarantee:${USORA_ADDRESS}:${id}:${slot}`;
    if (await startOnce(token, () => start(watchGuarantee, [id.toString(), refundTo], { hook: { token, metadata: { refundTo: mine } } }))) return;
    const owner = await getHookByToken(token).catch(() => null);
    if ((owner?.metadata as { refundTo?: string } | undefined)?.refundTo === mine) return;
  }
}
