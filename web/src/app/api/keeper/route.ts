import { collectOne, sweep, watch } from "@/lib/keeper";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Collects installments that are due. Safe to call by anyone, any time:
 * the contract only moves money that is due under an accepted agreement.
 *   GET  /api/keeper       → sweep every agreement and restart missing timers (daily cron, GitHub Actions)
 *   POST /api/keeper {id}  → collect one agreement and make sure its timer runs (the app, when a plan starts or is due)
 */
export async function GET() {
  try {
    const result = await sweep();
    return Response.json({ ok: result.errors.length === 0, ...result }, { status: result.errors.length ? 500 : 200 });
  } catch (e) {
    console.error("keeper sweep failed", e);
    return Response.json({ ok: false, error: "Sweep failed" }, { status: 500 });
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
    const { a, tx } = await collectOne(id);
    await watch(a);
    return Response.json({ ok: true, collected: !!tx, tx });
  } catch (e) {
    console.error("keeper collect failed", e);
    return Response.json({ ok: false, error: "Could not collect right now." }, { status: 500 });
  }
}
