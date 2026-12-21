import { createPublicClient, http, type Address } from "viem";
import { baseSepolia } from "viem/chains";

export const chain = baseSepolia;

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://sepolia.base.org";

export const USORA_ADDRESS = (process.env.NEXT_PUBLIC_USORA_ADDRESS || "0x4b19cF89E8157C802464ac2dF509cB4CBD209A1a") as Address;
export const TUSD_ADDRESS = (process.env.NEXT_PUBLIC_TUSD_ADDRESS || "0x2038523C5928C9e3f5BfFa49C7A055C738654F48") as Address;

export const TOKEN = { symbol: "tUSD", decimals: 6, name: "Test dollars" } as const;

export const publicClient = createPublicClient({
  chain,
  transport: http(RPC_URL, { batch: true, retryCount: 3 }),
  pollingInterval: 1_000,
});

export const explorer = {
  tx: (hash: string) => `https://base-sepolia.blockscout.com/tx/${hash}`,
  address: (a: string) => `https://base-sepolia.blockscout.com/address/${a}`,
};
