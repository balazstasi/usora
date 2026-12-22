import { createRemoteJWKSet, jwtVerify } from "jose";
import { isAddress, parseEther, type Address, type Hash } from "viem";
import { tusdAbi } from "@/lib/abi";
import { PRIVY_APP_ID, REAL_MONEY, TOKEN, publicClient } from "@/lib/chain";
import { relayer, send } from "@/lib/relayer";

export const dynamic = "force-dynamic";

const STARTER_DOLLARS = 1_000_000000n; // $1,000
const DOLLAR_FLOOR = 100_000000n; // top up when below $100
const COOLDOWN_MS = 60_000;

// Gas costs real money on mainnet, so gifts are small and only for signed-in people who are new or active enough.
const GAS_FLOOR = parseEther(REAL_MONEY ? "0.00002" : "0.0001");
const GAS_TOPUP = parseEther(REAL_MONEY ? "0.00005" : "0.0003");
const MAX_GIFTED_TXS = 100;
const GIFTS_PER_DAY = 3;

const lastMint = new Map<string, number>();
const lastGas = new Map<string, number>();
const gifts = new Map<string, number[]>();

const privyKeys = createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${PRIVY_APP_ID}/jwks.json`));

/** The signed-in Privy user behind this request, or null. */
async function userOf(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, privyKeys, { issuer: "privy.io", audience: PRIVY_APP_ID, algorithms: ["ES256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

async function mayHaveGas(req: Request, address: Address) {
  if (!REAL_MONEY) return true;
  const user = await userOf(req);
  if (!user) return false;
  const today = (gifts.get(user) ?? []).filter((t) => Date.now() - t < 86_400_000);
  if (today.length >= GIFTS_PER_DAY || (await publicClient.getTransactionCount({ address })) > MAX_GIFTED_TXS) return false;
  gifts.set(user, [...today, Date.now()]);
  return true;
}

/**
 * Keeps wallets going: a little ETH for network fees and, on testnet only, play money.
 * Body: { address, wantDollars? }. wantDollars asks for another $1,000 even when not low.
 */
export async function POST(req: Request) {
  let body: { address?: string; wantDollars?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  if (!body.address || !isAddress(body.address)) {
    return Response.json({ ok: false, error: "Invalid address" }, { status: 400 });
  }
  const address = body.address as Address;
  const key = address.toLowerCase();
  const rested = (map: Map<string, number>, ms: number) => Date.now() - (map.get(key) ?? 0) > ms;

  try {
    const out: { ok: true; gasTx?: Hash; mintTx?: Hash; note?: string } = { ok: true };

    const eth = await publicClient.getBalance({ address });
    if (eth < GAS_FLOOR && rested(lastGas, 20_000) && (await mayHaveGas(req, address))) {
      lastGas.set(key, Date.now());
      out.gasTx = await send(() => relayer().sendTransaction({ to: address, value: GAS_TOPUP }));
    }

    if (!REAL_MONEY) {
      const usd = await publicClient.readContract({ address: TOKEN.address, abi: tusdAbi, functionName: "balanceOf", args: [address] });
      if (body.wantDollars || usd < DOLLAR_FLOOR) {
        if (rested(lastMint, COOLDOWN_MS)) {
          lastMint.set(key, Date.now());
          out.mintTx = await send(() =>
            relayer().writeContract({ address: TOKEN.address, abi: tusdAbi, functionName: "mint", args: [address, STARTER_DOLLARS] }),
          );
        } else if (body.wantDollars) out.note = "Slow down: one top-up per minute.";
      }
    }
    return Response.json(out);
  } catch (e) {
    // Don't make people sit out a cooldown for something they never got.
    lastGas.delete(key);
    lastMint.delete(key);
    console.error("drip failed", e);
    return Response.json({ ok: false, error: "Could not top up, try again in a moment." }, { status: 500 });
  }
}
