import { createPublicClient, http, type Address } from "viem";
import { baseSepolia } from "viem/chains";

export const chain = baseSepolia;

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://sepolia.base.org";

export const USORA_ADDRESS = (process.env.NEXT_PUBLIC_USORA_ADDRESS || "0x0000000000000000000000000000000000000000") as Address;
export const TUSD_ADDRESS = (process.env.NEXT_PUBLIC_TUSD_ADDRESS || "0x0000000000000000000000000000000000000000") as Address;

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
