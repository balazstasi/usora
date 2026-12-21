import type { Address, Hex } from "viem";
import { encodeAbiParameters, keccak256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { usoraAbi } from "./abi";
import { USORA_ADDRESS, chain, publicClient } from "./chain";

export const STATUS = ["None", "Open", "Active", "Repaid", "Cancelled", "Requested"] as const;
export type Status = (typeof STATUS)[number];

export type Agreement = {
  id: bigint;
  lender: Address;
  borrower: Address;
  claimSigner: Address;
  token: Address;
  principal: bigint;
  totalRepay: bigint;
  repaid: bigint;
  installments: number;
  paidCount: number;
  interval: number;
  createdAt: number;
  acceptedAt: number;
  status: Status;
  note: string;
};

type RawAgreement = {
  lender: Address;
  borrower: Address;
  claimSigner: Address;
  token: Address;
  principal: bigint;
  totalRepay: bigint;
  repaid: bigint;
  installments: number;
  paidCount: number;
  interval: bigint;
  createdAt: bigint;
  acceptedAt: bigint;
  status: number;
  note: string;
};

export function normalize(id: bigint, r: RawAgreement): Agreement {
  return {
    id,
    lender: r.lender,
    borrower: r.borrower,
    claimSigner: r.claimSigner,
    token: r.token,
    principal: r.principal,
    totalRepay: r.totalRepay,
    repaid: r.repaid,
    installments: Number(r.installments),
    paidCount: Number(r.paidCount),
    interval: Number(r.interval),
    createdAt: Number(r.createdAt),
    acceptedAt: Number(r.acceptedAt),
    status: STATUS[r.status] ?? "None",
    note: r.note,
  };
}

export async function fetchAgreement(id: bigint): Promise<Agreement> {
  const raw = (await publicClient.readContract({
    address: USORA_ADDRESS,
    abi: usoraAbi,
    functionName: "get",
    args: [id],
  })) as RawAgreement;
  return normalize(id, raw);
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
  return res.map((r, i) => normalize(ids[i], r as RawAgreement));
}

/** Pure schedule maths, mirrors the contract. */
export function installmentAmount(a: Pick<Agreement, "totalRepay" | "installments">, index: number) {
  const n = BigInt(a.installments);
  const base = a.totalRepay / n;
  return index === a.installments - 1 ? a.totalRepay - base * (n - 1n) : base;
}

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
    else if (a.acceptedAt && due <= now) state = now - due > 90 ? "late" : "due";
    return { index: i, amount: installmentAmount(a, i), due, state };
  });
}

// ---------------------------------------------------------------- claim links

/** A fresh key whose public address is stored on-chain; the key itself only lives in the link. */
export function newClaimKey() {
  const pk = generatePrivateKey();
  return { pk, address: privateKeyToAccount(pk).address };
}

/** Where this browser remembers a link key it made. */
export const claimKeySlot = (id: bigint | string) => `usora:key:${USORA_ADDRESS}:${id}`;

export function claimUrl(origin: string, id: bigint, pk: Hex) {
  return `${origin}/a/${id}#k=${pk.slice(2)}`;
}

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
