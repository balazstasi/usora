import "server-only";
import type { Agreement } from "./agreements";
import { USORA_ADDRESS } from "./chain";
import { hasDb, query } from "./db";
import { APP_URL, canMail, sendMail } from "./mail";
import { compose, isSoon, noticesFor } from "./notices";
import { peopleAt } from "./people";
import { usdBalance } from "./wallet";

const loanKey = (id: bigint) => `${USORA_ADDRESS}:${id}`;

/** Email the two people whatever is new about their plan. Never throws: a lost email must not stop a payment. */
export async function notify(a: Agreement) {
  if (!hasDb() || !canMail()) return;
  try {
    const now = Math.floor(Date.now() / 1000);
    const has = isSoon(a, now) ? await usdBalance(a.borrower) : null;
    const notices = noticesFor(a, now, has);
    if (!notices.length) return;

    // Whoever inserts the row sends the email, so two servers looking at once don't both do it.
    const won = await query<{ key: string }>(
      "insert into notices (loan, key) select $1, unnest($2::text[]) on conflict do nothing returning key",
      [loanKey(a.id), notices.map((n) => n.key)],
    );
    if (!won.length) return;
    const people = await peopleAt([a.lender, a.borrower]);
    for (const n of notices.filter((n) => won.some((w) => w.key === n.key))) {
      const [me, other] = (n.to === "lender" ? [a.lender, a.borrower] : [a.borrower, a.lender]).map((x) => people.get(x.toLowerCase()));
      try {
        if (me?.email && me.reminders) {
          const mail = compose(n, a, now, other?.name ?? null, has);
          await sendMail(me.email, mail, mail.button === "Add money" ? `${APP_URL}/me` : `${APP_URL}/a/${a.id}`);
        }
        await query("update notices set sent_at = now() where loan = $1 and key = $2", [loanKey(a.id), n.key]);
      } catch (e) {
        console.error(`email ${n.key} for plan ${a.id} failed, the next sweep tries again`, e);
      }
    }
  } catch (e) {
    console.error(`emails for plan ${a.id} failed`, e);
  }
}

/** Plans with emails that didn't go out. Forgets those attempts, so `notify` sends whatever still makes sense. */
export async function takeUnsent(): Promise<bigint[]> {
  if (!hasDb() || !canMail()) return [];
  const rows = await query<{ loan: string }>(
    "delete from notices where sent_at is null and created_at < now() - interval '5 minutes' and loan like $1 returning loan",
    [`${USORA_ADDRESS}:%`],
  );
  return [...new Set(rows.map((r) => r.loan.split(":")[1]))].map(BigInt);
}
