/**
 * Live test of the contracts and the keeper backend on Base Sepolia, no browser involved.
 * Uses throwaway wallets topped up by the app's own /api/drip, and never collects anything itself:
 * every payment has to be made by the app's timers.
 *
 *   APP_URL=http://localhost:3077 pnpm exec tsx scripts/onchain-e2e.ts
 */
import { createWalletClient, http, parseEventLogs, zeroAddress, type Address, type Hash } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { tusdAbi, usoraAbi } from "../src/lib/abi";
import { fetchAgreement, fetchRecord, maxOwed, newClaimKey, signClaim } from "../src/lib/agreements";
import { REAL_MONEY, RPC_URL, TOKEN, USORA_ADDRESS, chain, publicClient as pub } from "../src/lib/chain";

if (REAL_MONEY) throw new Error("This test is for the testnet only.");
const APP = process.env.APP_URL || "http://localhost:3077";
const usora = { address: USORA_ADDRESS, abi: usoraAbi } as const;
const usd = { address: TOKEN.address, abi: tusdAbi } as const;
const $ = (n: number) => BigInt(Math.round(n * 1e6));

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const pause = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const post = async (path: string, body: unknown) => {
  const res = await fetch(APP + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!json.ok) throw new Error(`${path}: ${JSON.stringify(json)}`);
  return json;
};
const mined = async (hash: Hash) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx failed ${hash}`);
  await pause(2); // the public RPC is load balanced; let every node catch up
  return r;
};
const idOf = async (hash: Hash) => parseEventLogs({ abi: usoraAbi, logs: (await mined(hash)).logs, eventName: ["Created", "Requested"] })[0].args.id;
const balance = (a: Address) => pub.readContract({ ...usd, functionName: "balanceOf", args: [a] });
function check(ok: boolean, what: string, detail?: unknown) {
  log(ok ? "  ok  " : " FAIL ", what, detail ?? "");
  if (!ok) throw new Error(what);
}

async function person(name: string) {
  const w = createWalletClient({ account: privateKeyToAccount(generatePrivateKey()), chain, transport: http(RPC_URL) });
  const { gasTx, mintTx } = await post("/api/drip", { address: w.account.address });
  await Promise.all([gasTx, mintTx].map(mined));
  log(name, w.account.address);
  return w;
}

async function until(id: bigint, what: string, seconds: number, done: (a: Awaited<ReturnType<typeof fetchAgreement>>) => boolean) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(4)) {
    const a = await fetchAgreement(id);
    if (done(a)) return a;
  }
  throw new Error(`timed out waiting until ${what}: ${JSON.stringify(await fetchAgreement(id), (_, v) => (typeof v === "bigint" ? `${v}` : v))}`);
}

async function main() {
  const lender = await person("lender");
  const borrower = await person("borrower");
  const friend = await person("guarantor");
  const [L, B, G] = [lender, borrower, friend].map((w) => w.account.address);
  const terms = { principal: $(90), totalRepay: $(99), installments: 2, interval: 60n, deposit: 0n, guarantee: 0n, lateFee: 0n };

  log("1. send with a claim link, everything paid on time");
  const link = newClaimKey();
  await mined(await lender.writeContract({ ...usd, functionName: "approve", args: [USORA_ADDRESS, $(1000)] }));
  const one = await idOf(await lender.writeContract({ ...usora, functionName: "create", args: [terms, zeroAddress, link.address, "e2e"] }));
  await mined(await borrower.writeContract({ ...usd, functionName: "approve", args: [USORA_ADDRESS, $(1000)] }));
  await mined(await borrower.writeContract({ ...usora, functionName: "accept", args: [one, await signClaim(link.pk, one, B)] }));
  await post("/api/keeper", { id: one.toString() }); // what the app does when a plan starts
  await until(one, "the timer collected both payments", 240, (a) => a.status === "Repaid");
  check((await balance(L)) === $(1009) && (await balance(B)) === $(991), "lender +$9, borrower -$9");

  log("2. ask with a deposit, a guarantor and a late fee, then stop paying");
  const secured = { ...terms, deposit: $(30), guarantee: $(80), lateFee: $(2) };
  await mined(await borrower.writeContract({ ...usd, functionName: "approve", args: [USORA_ADDRESS, secured.deposit + maxOwed(secured)] }));
  const two = await idOf(await borrower.writeContract({ ...usora, functionName: "request", args: [secured, zeroAddress, "e2e secured"] }));
  check((await balance(B)) === $(961), "deposit is locked straight away");
  const refused = await pub.simulateContract({ ...usora, functionName: "fund", args: [two], account: L }).then(() => false, (e) => /NeedsGuarantor/.test(String(e)));
  check(refused, "nobody can lend before the guarantor has paid");

  const { state } = await post("/api/guarantee", { id: two.toString(), refundTo: G });
  check(state === "waiting", "the server watches the payment address");
  const payTo = await pub.readContract({ ...usora, functionName: "guaranteeAddress", args: [two, G] });
  await mined(await friend.writeContract({ ...usd, functionName: "transfer", args: [payTo, $(85)] })); // $5 too much
  await until(two, "the server locked the guarantee in", 120, (a) => a.guaranteeLeft === $(80));
  await pause(2);
  check((await balance(G)) === $(920), "the extra $5 came straight back");

  await mined(await lender.writeContract({ ...usora, functionName: "fund", args: [two] }));
  await mined(await borrower.writeContract({ ...usd, functionName: "transfer", args: [L, await balance(B)] })); // runs off with it
  const before = await balance(L);
  await post("/api/keeper", { id: two.toString() });
  const a = await until(two, "the lender was made whole", 420, (x) => x.status === "Repaid");
  await pause(2);
  const got = (await balance(L)) - before;
  check(got === $(99 + 4), "lender got every payment and both late fees", got);
  check(a.depositLeft === 0n && (await balance(G)) === $(1000 - (103 - 30)), "deposit went first, the guarantor covered the rest and got the remainder back");
  const r = await fetchRecord(B);
  check(r.onTime === 2 && r.late === 2 && r.repaid === 2 && r.overdue === 0, "track record", r);
  log("PASS");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
