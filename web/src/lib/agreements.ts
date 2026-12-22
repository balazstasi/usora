import type { Address, ContractFunctionReturnType, Hex } from "viem";
import { encodeAbiParameters, keccak256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { usoraAbi } from "./abi";
import { USORA_ADDRESS, chain, publicClient } from "./chain";

export const STATUS = ["None", "Open", "Active", "Repaid", "Cancelled", "Requested"] as const;
export type Status = (typeof STATUS)[number];

type Raw = ContractFunctionReturnType<typeof usoraAbi, "view", "get">;

/** An agreement as the contract stores it, with the terms flattened and seconds as numbers. */
export type Agreement = {
  id: bigint;
  lender: Address;
  borrower: Address;
  claimSigner: Address;
  guarantor: Address;
  principal: bigint;
  totalRepay: bigint;
  /** Agreed: what the borrower locks, what a guarantor locks, and what a late payment costs extra. */
  deposit: bigint;
  guarantee: bigint;
  lateFee: bigint;
  /** Locked in the contract right now. */
  depositLeft: bigint;
  guaranteeLeft: bigint;
  repaid: bigint;
  partialPaid: bigint;
  installments: number;
  paidCount: number;
  interval: number;
  createdAt: number;
  acceptedAt: number;
  missedSince: number;
  status: Status;
  note: string;
};

export function normalize(id: bigint, r: Raw): Agreement {
  const { terms: t } = r;
  return {
    id,
    lender: r.lender,
    borrower: r.borrower,
    claimSigner: r.claimSigner,
    guarantor: r.guarantor,
    principal: t.principal,
    totalRepay: t.totalRepay,
    deposit: t.deposit,
    guarantee: t.guarantee,
    lateFee: t.lateFee,
    depositLeft: r.depositLeft,
    guaranteeLeft: r.guaranteeLeft,
    repaid: r.repaid,
    partialPaid: r.partialPaid,
    installments: t.installments,
    paidCount: r.paidCount,
    interval: Number(t.interval),
    createdAt: Number(r.createdAt),
    acceptedAt: Number(r.acceptedAt),
    missedSince: Number(r.missedSince),
    status: STATUS[r.status] ?? "None",
    note: r.note,
  };
}

export async function fetchAgreement(id: bigint): Promise<Agreement> {
  return normalize(id, await publicClient.readContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "get", args: [id] }));
}

export async function fetchAgreements(ids: readonly bigint[]): Promise<Agreement[]> {
  if (ids.length === 0) return [];
  const res = await publicClient.multicall({
    allowFailure: false,
    contracts: ids.map((id) => ({
      address: USORA_ADDRESS,
      abi: usoraAbi,
      functionName: "get" as const,
      args: [id] as const,
    })),
  });
  return res.map((r, i) => normalize(ids[i], r));
}

/** Pure schedule maths, mirrors the contract. */
export function installmentAmount(a: Pick<Agreement, "totalRepay" | "installments">, index: number) {
  const n = BigInt(a.installments);
  const base = a.totalRepay / n;
  return index === a.installments - 1 ? a.totalRepay - base * (n - 1n) : base;
}

/** The most a plan can cost: every payment, each with a late fee. This is what the borrower authorises. */
export const maxOwed = (a: Pick<Agreement, "totalRepay" | "lateFee" | "installments">) => a.totalRepay + a.lateFee * BigInt(a.installments);

const MAX_GRACE = 3 * 86_400;
export const graceOf = (interval: number) => Math.min(interval, MAX_GRACE);

/** Plans that run in minutes or hours, for trying things out. */
export const isQuick = (interval: number) => interval < 86_400;

/** How long before a payment the borrower is reminded: a day, or 6 hours for daily plans. Quick plans don't remind. */
export const reminderLead = (interval: number) => (isQuick(interval) ? 0 : Math.min(86_400, interval / 4));

const dueDate = (a: Agreement, index: number) => a.acceptedAt + a.interval * (index + 1);

export const dueCount = (a: Agreement, now: number) =>
  a.acceptedAt ? Math.min(a.installments, Math.max(0, Math.floor((now - a.acceptedAt) / a.interval))) : 0;

/** When the fee and the security kick in for the current payment, or null if no miss is on record. */
export const graceEnds = (a: Agreement) =>
  a.missedSince ? Math.max(dueDate(a, a.paidCount), a.missedSince) + graceOf(a.interval) : null;

/** What is left of the current payment, late fee included once it applies. */
export function owedNow(a: Agreement, now: number) {
  const ends = graceEnds(a);
  return installmentAmount(a, a.paidCount) + (ends !== null && now >= ends ? a.lateFee : 0n) - a.partialPaid;
}

export const needsGuarantor = (a: Agreement) => (a.status === "Open" || a.status === "Requested") && a.guaranteeLeft < a.guarantee;

export type ScheduleRow = {
  index: number;
  amount: bigint;
  due: number; // unix seconds (estimated before acceptance)
  state: "paid" | "due" | "late" | "upcoming";
};

export function schedule(a: Agreement, now: number): ScheduleRow[] {
  const start = a.acceptedAt || now;
  return Array.from({ length: a.installments }, (_, i) => {
    const due = start + a.interval * (i + 1);
    let state: ScheduleRow["state"] = "upcoming";
    if (i < a.paidCount) state = "paid";
    else if (a.acceptedAt && due <= now) state = a.missedSince || now - due > 90 ? "late" : "due";
    return { index: i, amount: installmentAmount(a, i), due, state };
  });
}

/** Ask the server to collect what is due and keep a timer running. The daily sweep covers it if this fails. */
export const nudge = (id: bigint) => fetch("/api/keeper", { method: "POST", body: JSON.stringify({ id: id.toString() }) }).catch(() => {});

// ---------------------------------------------------------------- track record

export type TrackRecord = { loans: number; repaid: number; onTime: number; late: number; overdue: number };

export async function fetchRecord(address: Address): Promise<TrackRecord> {
  const [loans, repaid, onTime, late, overdue] = await publicClient.readContract({
    address: USORA_ADDRESS,
    abi: usoraAbi,
    functionName: "records",
    args: [address],
  });
  return { loans, repaid, onTime, late, overdue };
}

// ---------------------------------------------------------------- claim links

/** A fresh key whose public address is stored on-chain; the key itself only lives in the link. */
export function newClaimKey() {
  const pk = generatePrivateKey();
  return { pk, address: privateKeyToAccount(pk).address };
}

/** Where this browser remembers a link key it made. */
export const claimKeySlot = (id: bigint | string) => `usora:key:${USORA_ADDRESS}:${id}`;

/** `t` lets whoever opens the link see your name. Both parts stay behind the #, so they never show up in server logs. */
const withParts = (url: string, parts: Record<string, string | null | undefined>) => {
  const hash = Object.entries(parts).flatMap(([k, v]) => (v ? [`${k}=${v}`] : []));
  return hash.length ? `${url}#${hash.join("&")}` : url;
};

export const claimUrl = (origin: string, id: bigint, pk: Hex | null, t?: string | null) => withParts(`${origin}/a/${id}`, { k: pk?.slice(2), t });

export const guarantorUrl = (origin: string, id: bigint, t?: string | null) => withParts(`${origin}/g/${id}`, { t });

export const readLinkToken = (hash: string) => /[#&]t=([\w-]{16})(?:&|$)/.exec(hash)?.[1] ?? null;

export function readClaimKey(hash: string): Hex | null {
  const m = /k=([0-9a-fA-F]{64})/.exec(hash);
  return m ? (`0x${m[1]}` as Hex) : null;
}

/** Signature that hands agreement `id` to `claimer`. Mirrors Usora.claimDigest. */
export async function signClaim(pk: Hex, id: bigint, claimer: Address) {
  const inner = keccak256(
    encodeAbiParameters(
      [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "address" }],
      ["usora.claim", BigInt(chain.id), USORA_ADDRESS, id, claimer],
    ),
  );
  return privateKeyToAccount(pk).signMessage({ message: { raw: inner } });
}
