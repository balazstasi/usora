import type { BrowserContext } from "@playwright/test";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

const transport = http(process.env.RPC_URL || "https://sepolia.base.org", { retryCount: 5, retryDelay: 300 });

/**
 * Installs a browser wallet (announced like MetaMask or Rabby announce themselves) backed by a throwaway key.
 * It starts on Ethereum mainnet, like most people's do, so the app has to switch it to Base.
 */
export async function installWallet(ctx: BrowserContext, pk: Hex = generatePrivateKey()) {
  const account = privateKeyToAccount(pk);
  const client = createWalletClient({ account, chain: baseSepolia, transport });
  const rpc = createPublicClient({ chain: baseSepolia, transport });
  const sent: Hex[] = [];
  let chainId = "0x1";
  let approved = false; // sites see no accounts until they ask

  await ctx.exposeFunction("__wallet", async (method: string, params: unknown[]) => {
    switch (method) {
      case "eth_requestAccounts":
        approved = true;
        return [account.address];
      case "eth_accounts":
        return approved ? [account.address] : [];
      case "eth_chainId":
        return chainId;
      case "wallet_addEthereumChain":
      case "wallet_switchEthereumChain":
        chainId = (params[0] as { chainId: string }).chainId;
        return null;
      case "personal_sign":
        return account.signMessage({ message: { raw: params[0] as Hex } });
      case "eth_sendTransaction": {
        if (Number(chainId) !== baseSepolia.id) throw new Error("wallet is on the wrong network");
        const { to, data, value } = params[0] as { to: Hex; data?: Hex; value?: Hex };
        const hash = await client.sendTransaction({ to, data, value: value ? BigInt(value) : undefined });
        sent.push(hash);
        return hash;
      }
      default:
        return rpc.request({ method, params } as never);
    }
  });
  await ctx.addInitScript(() => {
    const handlers: Record<string, ((x: unknown) => void)[]> = {};
    const provider = {
      request: async ({ method, params = [] }: { method: string; params?: unknown[] }) => {
        const out = await (window as never as { __wallet: (m: string, p: unknown[]) => Promise<unknown> }).__wallet(method, params);
        if (method === "wallet_switchEthereumChain") handlers.chainChanged?.forEach((h) => h((params[0] as { chainId: string }).chainId));
        return out;
      },
      on: (e: string, h: (x: unknown) => void) => void (handlers[e] ??= []).push(h),
      removeListener: (e: string, h: (x: unknown) => void) => void (handlers[e] = (handlers[e] ?? []).filter((x) => x !== h)),
    };
    const info = {
      uuid: "5b1c9c1e-6b0f-4b0a-9d0e-0a0b0c0d0e0f",
      name: "Pocket",
      icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32'><circle cx='16' cy='16' r='16'/></svg>",
      rdns: "test.pocket",
    };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  });
  return { address: account.address, pk, sent };
}
