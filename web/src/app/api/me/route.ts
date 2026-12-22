import { isAddress, isHex } from "viem";
import { privyAccount, userOf } from "@/lib/auth";
import { publicClient } from "@/lib/chain";
import { hasDb, query } from "@/lib/db";
import { cleanName, walletProof, type Profile } from "@/lib/profile";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

type Row = { name: string | null; email: string | null; reminders: boolean; owned: boolean; stale: boolean };
const load = async (user: string, address: string) =>
  (
    await query<Row>(
      `select name, email, reminders, synced_at < now() - interval '1 minute' as stale,
              exists (select 1 from wallets where address = $2 and user_id = $1) as owned
       from users where id = $1`,
      [user, address],
    )
  )[0];

/**
 * My name and reminder settings.
 * Body: { address, name?, reminders?, signature?, sync? }. `address` is the wallet in use, `signature` proves it's
 * mine when Privy doesn't know it, and `sync` re-reads my verified email.
 */
export async function POST(req: Request) {
  if (!hasDb()) return bad("Names are not available right now.", 503);
  const user = await userOf(req);
  if (!user) return bad("Sign in first.", 401);

  let body: { address?: unknown; name?: unknown; reminders?: unknown; signature?: unknown; sync?: unknown };
  try {
    body = await req.json();
  } catch {
    return bad("Bad request");
  }
  if (typeof body?.address !== "string" || !isAddress(body.address)) return bad("Bad request");
  const address = body.address.toLowerCase();
  const name = body.name === undefined ? undefined : cleanName(body.name);
  if (name === null) return bad("Use letters only, up to 30.");

  try {
    let row = await load(user, address);
    if (!row || body.sync === true || (!row.owned && row.stale)) {
      const { email, wallets } = await privyAccount(req);
      await query(
        `insert into users (id, email) values ($1, $2)
         on conflict (id) do update set email = excluded.email, synced_at = now()`,
        [user, email],
      );
      await query(
        `insert into wallets (address, user_id) select unnest($2::text[]), $1
         on conflict (address) do update set user_id = excluded.user_id`,
        [user, wallets],
      );
      row = await load(user, address);
    }
    if (!row.owned && isHex(body.signature)) {
      const ok = await publicClient.verifyMessage({ address: body.address, message: walletProof(user, address), signature: body.signature });
      if (!ok) return bad("That signature is from another wallet.");
      await query("insert into wallets (address, user_id) values ($1, $2) on conflict (address) do update set user_id = excluded.user_id", [address, user]);
    }
    if (name !== undefined) await query("update users set name = $2 where id = $1", [user, name || null]);
    if (typeof body.reminders === "boolean") await query("update users set reminders = $2 where id = $1", [user, body.reminders]);

    const now = await load(user, address);
    const profile: Profile = { name: now.name, email: now.email, reminders: now.reminders, owned: now.owned };
    return Response.json({ ok: true, profile });
  } catch (e) {
    console.error("profile failed", e);
    return bad("Could not save that right now.", 500);
  }
}
