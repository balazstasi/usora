import "server-only";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { PRIVY_APP_ID } from "./chain";

const privyKeys = createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${PRIVY_APP_ID}/jwks.json`));

const bearer = (req: Request) => req.headers.get("authorization")?.replace(/^Bearer /, "") || null;

/** The signed-in Privy user behind this request, or null. */
export async function userOf(req: Request) {
  const token = bearer(req);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, privyKeys, { issuer: "privy.io", audience: PRIVY_APP_ID, algorithms: ["ES256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** What Privy has verified about the person making this request, read with their own token. */
export async function privyAccount(req: Request): Promise<{ email: string | null; wallets: string[] }> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://auth.privy.io/api/v1/users/me", {
      headers: { authorization: `Bearer ${bearer(req)}`, "privy-app-id": PRIVY_APP_ID },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 429 && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
      continue;
    }
    if (!res.ok) throw new Error(`Privy answered ${res.status}`);
    const { user } = (await res.json()) as { user: { linked_accounts: { type: string; address?: string; email?: string; chain_type?: string }[] } };
    const of = (type: string) => user.linked_accounts.filter((a) => a.type === type);
    return {
      email: of("email")[0]?.address ?? of("google_oauth")[0]?.email ?? null,
      wallets: of("wallet").flatMap((w) => (w.address && w.chain_type === "ethereum" ? [w.address.toLowerCase()] : [])),
    };
  }
}
