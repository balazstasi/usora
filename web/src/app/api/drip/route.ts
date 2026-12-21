import { isAddress, parseEther, type Address, type Hash } from "viem";
import { tusdAbi } from "@/lib/abi";
import { TUSD_ADDRESS, publicClient } from "@/lib/chain";
import { relayer, send } from "@/lib/relayer";

export const dynamic = "force-dynamic";

const GAS_FLOOR = parseEther("0.0001");
const GAS_TOPUP = parseEther("0.0003");
const STARTER_DOLLARS = 1_000_000000n; // $1,000
const DOLLAR_FLOOR = 100_000000n; // top up when below $100
const MANUAL_COOLDOWN_MS = 60_000;

const lastManual = new Map<string, number>();
const recentAuto = new Map<string, number>();

/**
 * Testnet faucet: gives a wallet enough gas for its transactions and starter test dollars.
 * Body: { address, wantDollars? } — wantDollars asks for another $1,000 even when not low.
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

  try {
    const [eth, usd] = await Promise.all([
      publicClient.getBalance({ address }),
      publicClient.readContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "balanceOf", args: [address] }),
    ]);

    const out: { ok: true; gasTx?: Hash; mintTx?: Hash; note?: string } = { ok: true };
    const r = relayer();

    const gasKey = `gas:${address.toLowerCase()}`;
    if (eth < GAS_FLOOR && Date.now() - (recentAuto.get(gasKey) ?? 0) > 20_000) {
      recentAuto.set(gasKey, Date.now());
      out.gasTx = await send(() => r.sendTransaction({ to: address, value: GAS_TOPUP }));
    }

    const key = address.toLowerCase();
    let mint = (usd as bigint) < DOLLAR_FLOOR && Date.now() - (recentAuto.get(key) ?? 0) > MANUAL_COOLDOWN_MS;
    if (body.wantDollars && !mint) {
      const last = lastManual.get(address.toLowerCase()) ?? 0;
      if (Date.now() - last < MANUAL_COOLDOWN_MS) out.note = "Slow down: one top-up per minute.";
      else mint = true;
    }
    if (mint) {
      lastManual.set(key, Date.now());
      recentAuto.set(key, Date.now());
      out.mintTx = await send(() =>
        r.writeContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "mint", args: [address, STARTER_DOLLARS] }),
      );
    }
    return Response.json(out);
  } catch (e) {
    console.error("drip failed", e);
    return Response.json({ ok: false, error: "Faucet is busy, try again in a moment." }, { status: 500 });
  }
}
