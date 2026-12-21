/**
 * Live end-to-end test of the Usora contracts on Base Sepolia, no browser involved.
 * Lender creates a claim-link agreement, borrower accepts with the link key, a keeper
 * collects each installment as it falls due, balances are checked at the end.
 *
 *   RELAYER_PRIVATE_KEY=0x… LENDER_PK=0x… BORROWER_PK=0x… pnpm tsx scripts/onchain-e2e.ts
 *   (set KEEPER_URL=https://… to collect through the deployed /api/keeper instead)
 */
import { createPublicClient, createWalletClient, http, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { tusdAbi, usoraAbi } from "../src/lib/abi";
import deployments from "../../contracts/deployments.json";

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing ${k}`);
  return v as Hex;
};
const rpc = http(process.env.RPC_URL || "https://sepolia.base.org");
const pub = createPublicClient({ chain: baseSepolia, transport: rpc, pollingInterval: 1000 });
const wallet = (pk: Hex) => createWalletClient({ account: privateKeyToAccount(pk), chain: baseSepolia, transport: rpc });
const relayer = wallet(env("RELAYER_PRIVATE_KEY"));
const lender = wallet(env("LENDER_PK"));
const borrower = wallet(env("BORROWER_PK"));
const USORA = deployments.usora as Hex;
const TUSD = deployments.tusd as Hex;

const INTERVAL = 60n;
const N = 3;
const PRINCIPAL = 90_000000n; // $90
const REPAY = 99_000000n; // $99

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = async (hash: Hex) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx failed ${hash}`);
  return r;
};
const bal = (a: Hex) => pub.readContract({ address: TUSD, abi: tusdAbi, functionName: "balanceOf", args: [a] }) as Promise<bigint>;

async function main() {
  const L = lender.account.address, B = borrower.account.address;
  // fund both with gas + dollars, like /api/drip does
  for (const who of [L, B]) {
    await wait(await relayer.sendTransaction({ to: who, value: parseEther("0.0003") }));
    await wait(await relayer.writeContract({ address: TUSD, abi: tusdAbi, functionName: "mint", args: [who, 1_000_000000n] }));
  }
  const l0 = await bal(L), b0 = await bal(B);
  log("funded", { l0, b0 });

  // lender creates a claim-link agreement
  const linkPk = ("0x" + [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("")) as Hex;
  const link = privateKeyToAccount(linkPk);
  await wait(await lender.writeContract({ address: TUSD, abi: tusdAbi, functionName: "approve", args: [USORA, PRINCIPAL] }));
  const { result: id, request } = await pub.simulateContract({
    account: lender.account, address: USORA, abi: usoraAbi, functionName: "create",
    args: [TUSD, PRINCIPAL, REPAY, N, INTERVAL, "0x0000000000000000000000000000000000000000", link.address, "e2e test"],
  });
  await wait(await lender.writeContract(request));
  log("created agreement", id);

  // borrower accepts via the link key
  const digest = await pub.readContract({ address: USORA, abi: usoraAbi, functionName: "claimDigest", args: [id, B] });
  void digest;
  const { signClaimRaw } = await import("./sign-claim");
  const sig = await signClaimRaw(linkPk, id, B, USORA);
  await wait(await borrower.writeContract({ address: TUSD, abi: tusdAbi, functionName: "approve", args: [USORA, REPAY] }));
  await wait(await borrower.writeContract({ address: USORA, abi: usoraAbi, functionName: "accept", args: [id, sig] }));
  log("accepted; borrower got", (await bal(B)) - b0);

  // keeper collects as installments fall due
  for (let i = 1; i <= N; i++) {
    for (;;) {
      const ok = await pub.readContract({ address: USORA, abi: usoraAbi, functionName: "isCollectable", args: [id] });
      if (ok) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
    if (process.env.KEEPER_URL) {
      // exercise the deployed keeper endpoint instead of collecting directly
      const res = await fetch(`${process.env.KEEPER_URL}/api/keeper`);
      log("keeper", res.status, await res.text());
    } else {
      await wait(await relayer.writeContract({ address: USORA, abi: usoraAbi, functionName: "collect", args: [id] }));
    }
    const a = await pub.readContract({ address: USORA, abi: usoraAbi, functionName: "get", args: [id] });
    log(`installment ${i}: paid ${a.paidCount}/${a.installments}, repaid ${a.repaid}, status ${a.status}`);
  }

  const l1 = await bal(L), b1 = await bal(B);
  const a = await pub.readContract({ address: USORA, abi: usoraAbi, functionName: "get", args: [id] });
  const pass = l1 - l0 === REPAY - PRINCIPAL && b0 - b1 === REPAY - PRINCIPAL && a.status === 3;
  log(pass ? "PASS" : "FAIL", { lenderProfit: l1 - l0, borrowerCost: b0 - b1, status: a.status });
  if (!pass) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
