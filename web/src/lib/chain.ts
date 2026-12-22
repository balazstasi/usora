import { createPublicClient, http, type Address, type Chain } from "viem";
import { base, baseSepolia } from "viem/chains";

type Network = {
  chain: Chain;
  /** Real dollars. Turns off the faucet, guest accounts and minute-long plans. */
  real: boolean;
  /** Kept in code, next to the ABI it belongs to, so a deployment can never mix versions. */
  usora: Address | null;
  token: { address: Address; symbol: string; decimals: number };
  rpc: string;
  explorer: string;
};

const NETWORKS = {
  "base-sepolia": {
    chain: baseSepolia,
    real: false,
    usora: "0xb5Ba258C4e91721698A2465a6AAa097a88199cA0",
    token: { address: "0x2038523C5928C9e3f5BfFa49C7A055C738654F48", symbol: "tUSD", decimals: 6 },
    rpc: "https://sepolia.base.org",
    explorer: "https://base-sepolia.blockscout.com",
  },
  base: {
    chain: base,
    real: true,
    usora: null, // set this after running contracts/script/Deploy.s.sol on Base
    token: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6 },
    rpc: "https://mainnet.base.org",
    explorer: "https://base.blockscout.com",
  },
} satisfies Record<string, Network>;

// The one switch between play money and real money.
const name = process.env.NEXT_PUBLIC_NETWORK || "base-sepolia";
const network: Network | undefined = NETWORKS[name as keyof typeof NETWORKS];
if (!network) throw new Error(`NEXT_PUBLIC_NETWORK must be one of ${Object.keys(NETWORKS).join(", ")}`);
if (!network.usora) throw new Error(`Usora is not deployed on ${name} yet`);

// Public client id (not a secret).
export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "cmxxni4fq02e90il577xln3zm";

export const chain = network.chain;
export const REAL_MONEY = network.real;
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || network.rpc;
export const USORA_ADDRESS = network.usora;
export const TOKEN = network.token;

// Public RPCs turn you away when it's busy, so back off for up to ~10 seconds before giving up.
export const transport = http(RPC_URL, { batch: true, retryCount: 5, retryDelay: 300 });

export const publicClient = createPublicClient({
  chain,
  transport,
  pollingInterval: 1_000,
});

export const explorer = {
  tx: (hash: string) => `${network.explorer}/tx/${hash}`,
  address: (a: string) => `${network.explorer}/address/${a}`,
};
