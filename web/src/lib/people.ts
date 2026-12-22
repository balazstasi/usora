import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { USORA_ADDRESS } from "./chain";
import { query } from "./db";

export type Person = { address: string; id: string; name: string | null; email: string | null; reminders: boolean };

/** Who is behind these wallets, keyed by lower case address. */
export async function peopleAt(addresses: string[]) {
  const wanted = [...new Set(addresses.map((a) => a.toLowerCase()))];
  const rows = await query<Person>(
    "select w.address, u.id, u.name, u.email, u.reminders from wallets w join users u on u.id = w.user_id where w.address = any($1)",
    [wanted],
  );
  return new Map(rows.map((r) => [r.address, r]));
}

/**
 * Loans are public and numbered, so names are only shown to the two people in a loan and to whoever holds a link
 * they shared. This is the part of the link that proves it.
 */
export function linkToken(id: bigint) {
  const secret = process.env.LINK_SECRET;
  return secret ? createHmac("sha256", secret).update(`${USORA_ADDRESS}:${id}`).digest("base64url").slice(0, 16) : null;
}

export function validToken(id: bigint, token: unknown) {
  const real = linkToken(id);
  if (!real || typeof token !== "string" || token.length !== real.length) return false;
  const given = Buffer.from(token);
  return given.length === real.length && timingSafeEqual(given, Buffer.from(real));
}
