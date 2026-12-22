import type { Address } from "viem";
import { dueCount, graceEnds, isQuick, owedNow, reminderLead, type Agreement } from "./agreements";
import { money, relative, shortAddr } from "./format";

const DAY = 86_400;

export type Notice = { key: string; to: "lender" | "borrower"; kind: "started" | "soon" | "paid" | "late" | "repaid" };

const nextDue = (a: Agreement) => a.acceptedAt + a.interval * (a.paidCount + 1);

/** Whether a payment is close enough to remind the borrower about. */
export const isSoon = (a: Agreement, now: number) =>
  a.status === "Active" && dueCount(a, now) <= a.paidCount && nextDue(a) - now <= reminderLead(a.interval);

/** Everything the two people should have heard about by now. The caller remembers which `key`s already went out. */
export function noticesFor(a: Agreement, now: number, borrowerHas: bigint | null): Notice[] {
  const both = (kind: Notice["kind"], key: string = kind): Notice[] => [
    { kind, key: `${key}:lender`, to: "lender" },
    { kind, key: `${key}:borrower`, to: "borrower" },
  ];
  if (a.status === "Repaid") return both("repaid");
  if (a.status !== "Active") return [];

  const quick = isQuick(a.interval); // minute-long test plans would fill an inbox
  const out: Notice[] = [];
  if (now - a.acceptedAt < 2 * DAY) out.push(...both("started"));
  if (a.paidCount > 0 && !quick) out.push({ kind: "paid", key: `paid:${a.paidCount}:lender`, to: "lender" });
  if (a.missedSince && dueCount(a, now) > a.paidCount) out.push(...both("late", quick ? "late" : `late:${a.paidCount + 1}`));
  if (isSoon(a, now)) {
    // Every payment of a weekly or slower plan. For faster ones only when the money isn't there.
    const short = borrowerHas !== null && borrowerHas < owedNow(a, now);
    if (short || a.interval >= 7 * DAY) out.push({ kind: "soon", key: `soon:${a.paidCount + 1}:borrower`, to: "borrower" });
  }
  return out;
}

export type Mail = { subject: string; lines: string[]; button: string };

/** `other` is the name of the person on the other side, if we know it. */
export function compose({ kind, to }: Notice, a: Agreement, now: number, other: string | null, borrowerHas: bigint | null): Mail {
  const who = other ?? shortAddr((to === "lender" ? a.borrower : a.lender) as Address);
  const owed = a.status === "Active" ? money(owedNow(a, now)) : "";
  const lender = to === "lender";
  const count = `${a.installments} payment${a.installments === 1 ? "" : "s"}`;

  switch (kind) {
    case "started":
      return {
        subject: `Your plan with ${who} has started`, // "You got $40" lands in spam
        lines: [
          `${lender ? `${who} got ${money(a.principal)} and pays` : `You got ${money(a.principal)} and pay`} back ${money(a.totalRepay)} in ${count}.`,
          ...(a.paidCount === 0 && nextDue(a) > now ? [`The first ${owed} ${lender ? "comes back" : "goes out"} ${relative(nextDue(a), now)}, on its own.`] : []),
        ],
        button: "See the plan",
      };
    case "soon": {
      const short = borrowerHas !== null && borrowerHas < owedNow(a, now);
      return {
        subject: short ? `Add money: ${owed} goes out ${relative(nextDue(a), now)}` : `${owed} goes out ${relative(nextDue(a), now)}`,
        lines: [
          `Payment ${a.paidCount + 1} of ${a.installments} to ${who}.`,
          short ? `You have ${money(borrowerHas!)}. Add at least ${money(owedNow(a, now) - borrowerHas!)} before then.` : "You have enough, so there’s nothing to do.",
        ],
        button: short ? "Add money" : "See the plan",
      };
    }
    case "paid":
      return {
        subject: `Payment ${a.paidCount} of ${a.installments} from ${who} is in`,
        lines: [`${money(a.repaid)} of ${money(a.totalRepay)} is back.`, ...(nextDue(a) > now ? [`The next ${owed} comes ${relative(nextDue(a), now)}.`] : [])],
        button: "See the plan",
      };
    case "late": {
      const ends = graceEnds(a);
      const locked = a.depositLeft + a.guaranteeLeft > 0n;
      const then = [a.lateFee > 0n && `a ${money(a.lateFee)} fee is added`, locked && "the locked money pays"].filter(Boolean).join(" and ");
      const after = then && ends && ends > now ? [`If it’s still not there ${relative(ends, now)}, ${then}.`] : [];
      return lender
        ? { subject: `${who}’s payment is late`, lines: [`${owed} was due, but the money wasn’t there. Usora keeps trying.`, ...after], button: "See the plan" }
        : { subject: `Your ${owed} payment didn’t go through`, lines: [`Payment ${a.paidCount + 1} of ${a.installments} to ${who} is late. Add money and it goes out on its own.`, ...after], button: "Add money" };
    }
    case "repaid":
      return {
        subject: lender ? `${who} paid everything back` : `You paid ${who} back`,
        lines: [`All ${money(a.totalRepay)}, in ${count}. This one’s done.`],
        button: "See the plan",
      };
  }
}
