import { userOf } from "@/lib/auth";
import { fetchAgreements } from "@/lib/agreements";
import { hasDb, query } from "@/lib/db";
import { linkToken, peopleAt, validToken } from "@/lib/people";

export const dynamic = "force-dynamic";

const MAX = 200;

/**
 * Names of the people in these loans. Body: { ids, t? }.
 * Answers for loans I'm part of, or for a single loan when `t` comes from its link. Leaves out the rest silently.
 */
export async function POST(req: Request) {
  let ids: bigint[];
  let t: unknown;
  try {
    const body = (await req.json()) as { ids: string[]; t?: unknown };
    if (!Array.isArray(body.ids) || body.ids.length > MAX || !body.ids.every((i) => typeof i === "string" && /^\d{1,18}$/.test(i))) throw new Error();
    ids = body.ids.map(BigInt);
    t = body.t;
  } catch {
    return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  if (!hasDb() || !ids.length) return Response.json({ ok: true, people: {} });

  try {
    const user = await userOf(req);
    const mine = new Set(user ? (await query<{ address: string }>("select address from wallets where user_id = $1", [user])).map((w) => w.address) : []);
    const invited = ids.length === 1 && validToken(ids[0], t);
    if (!mine.size && !invited) return Response.json({ ok: true, people: {} });

    const isMine = (a: string) => mine.has(a.toLowerCase());
    const loans = (await fetchAgreements(ids)).filter((a) => invited || isMine(a.lender) || isMine(a.borrower));
    const people = await peopleAt(loans.flatMap((a) => [a.lender, a.borrower]));
    const name = (a: string) => people.get(a.toLowerCase())?.name ?? null;
    return Response.json({
      ok: true,
      people: Object.fromEntries(loans.map((a) => [a.id.toString(), { lender: name(a.lender), borrower: name(a.borrower), t: linkToken(a.id) }])),
    });
  } catch (e) {
    console.error("people failed", e);
    return Response.json({ ok: false, error: "Could not look that up." }, { status: 500 });
  }
}
