import { isAddress, zeroAddress, type Address } from "viem";
import { settleGuarantee, watchPayment } from "@/lib/keeper";
import { TOKEN, USORA_ADDRESS } from "@/lib/chain";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FORBIDDEN = [zeroAddress, TOKEN.address, USORA_ADDRESS].map((a) => a.toLowerCase());

/** Body: { id, refundTo }. Locks in what a guarantor sent to their payment address, or keeps watching it. */
export async function POST(req: Request) {
  let id: bigint;
  let refundTo: Address;
  try {
    const body = (await req.json()) as { id?: string; refundTo?: string };
    id = BigInt(body.id ?? -1);
    if (id < 0n || !body.refundTo || !isAddress(body.refundTo) || FORBIDDEN.includes(body.refundTo.toLowerCase())) throw new Error();
    refundTo = body.refundTo;
  } catch {
    return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  try {
    const state = await settleGuarantee(id, refundTo);
    if (state === "waiting" || state === "short") await watchPayment(id, refundTo);
    return Response.json({ ok: true, state });
  } catch (e) {
    console.error("guarantee failed", e);
    return Response.json({ ok: false, error: "Could not check right now." }, { status: 500 });
  }
}
