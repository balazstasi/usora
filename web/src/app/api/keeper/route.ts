import { type Hash } from "viem";
import { usoraAbi } from "@/lib/abi";
import { USORA_ADDRESS, publicClient } from "@/lib/chain";
import { relayer, send } from "@/lib/relayer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Collects every installment that is due. Safe to call by anyone, any time:
 * the contract only moves money that is due under an accepted agreement.
 *   GET  /api/keeper            → scan all agreements (used by the scheduled job)
 *   POST /api/keeper {id}       → collect a single agreement (used by the app when a payment is due)
 */
export async function GET() {
  try {
    const count = (await publicClient.readContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "count" })) as bigint;
    const ids = (await publicClient.readContract({
      address: USORA_ADDRESS,
      abi: usoraAbi,
      functionName: "collectableIds",
      args: [0n, count],
    })) as readonly bigint[];
    if (ids.length === 0) return Response.json({ ok: true, scanned: Number(count), collected: [] });
    const r = relayer();
    const tx = await send(() =>
      r.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "collectMany", args: [ids] }),
    );
    await publicClient.waitForTransactionReceipt({ hash: tx });
    return Response.json({ ok: true, scanned: Number(count), collected: ids.map(String), tx });
  } catch (e) {
    console.error("keeper scan failed", e);
    return Response.json({ ok: false, error: String(e).slice(0, 300) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let id: bigint;
  try {
    const body = (await req.json()) as { id?: string | number };
    id = BigInt(body.id ?? -1);
    if (id < 0n) throw new Error();
  } catch {
    return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  try {
    const due = await publicClient.readContract({
      address: USORA_ADDRESS,
      abi: usoraAbi,
      functionName: "isCollectable",
      args: [id],
    });
    if (!due) return Response.json({ ok: true, collected: false });
    const r = relayer();
    const tx: Hash = await send(() =>
      r.writeContract({ address: USORA_ADDRESS, abi: usoraAbi, functionName: "collect", args: [id] }),
    );
    await publicClient.waitForTransactionReceipt({ hash: tx });
    return Response.json({ ok: true, collected: true, tx });
  } catch (e) {
    console.error("keeper collect failed", e);
    return Response.json({ ok: false, error: "Could not collect right now." }, { status: 500 });
  }
}
