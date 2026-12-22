import type { ConnectedWallet } from "@privy-io/react-auth";
import { createWalletClient, custom, type Address, type Hash } from "viem";
import { tusdAbi } from "./abi";
import { REAL_MONEY, TOKEN, chain, publicClient } from "./chain";

const MIN_GAS_WEI = 10_000_000_000_000n; // 0.00001 ETH: several Base transactions

export async function walletClient(wallet: ConnectedWallet) {
  if (Number(wallet.chainId.split(":").pop()) !== chain.id) await wallet.switchChain(chain.id);
  const provider = await wallet.getEthereumProvider();
  return createWalletClient({ account: wallet.address as Address, chain, transport: custom(provider) });
}
export type WalletClient = Awaited<ReturnType<typeof walletClient>>;

export const usdBalance = (address: Address) =>
  publicClient.readContract({ address: TOKEN.address, abi: tusdAbi, functionName: "balanceOf", args: [address] });

/** Ask the server for gas (and play money on testnet) and wait until it lands. */
export async function topUp(address: Address, opts: { force?: boolean; token?: string | null } = {}) {
  const res = await fetch("/api/drip", {
    method: "POST",
    headers: { "content-type": "application/json", ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: JSON.stringify({ address, wantDollars: opts.force ?? false }),
  });
  const json = (await res.json()) as { ok: boolean; gasTx?: Hash; mintTx?: Hash; error?: string; note?: string };
  const txs = [json.gasTx, json.mintTx].filter(Boolean) as Hash[];
  await Promise.all(txs.map((hash) => publicClient.waitForTransactionReceipt({ hash })));
  if (!json.ok) throw new Error(json.error || "Could not top up");
  return json;
}

/** Make sure there's gas, run `send` with the wallet, wait for the receipt. */
export async function sendTx(wallet: ConnectedWallet, send: (client: WalletClient) => Promise<Hash>, token?: string | null) {
  const address = wallet.address as Address;
  const gas = () => publicClient.getBalance({ address });
  const deadline = Date.now() + (REAL_MONEY ? 8_000 : 40_000);
  // A top-up can be in flight from another tab, or fail when the network is busy, so keep asking until it lands.
  while ((await gas()) < MIN_GAS_WEI && Date.now() < deadline) {
    await topUp(address, { token }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2_000));
  }
  // On mainnet the gift may be declined; the wallet itself then says what's missing.
  if (!REAL_MONEY && (await gas()) < MIN_GAS_WEI) throw new Error("The network is busy. Try again in a moment.");
  const hash = await send(await walletClient(wallet));
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction failed on-chain.");
  return hash;
}
