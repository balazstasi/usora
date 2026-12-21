import { createPublicClient, http, type Address } from "viem";
import { baseSepolia } from "viem/chains";

export const chain = baseSepolia;

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://sepolia.base.org";

// Kept in code, next to the ABI they belong to, so a deployment can never mix versions.
export const USORA_ADDRESS: Address = "0xa4F506EFd9461F6D80a721a484C96a73B884CD7d";
export const TUSD_ADDRESS: Address = "0x2038523C5928C9e3f5BfFa49C7A055C738654F48";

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
