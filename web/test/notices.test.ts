import assert from "node:assert/strict";
import { test } from "node:test";
import { reminderLead, type Agreement } from "../src/lib/agreements";
import { compose, noticesFor } from "../src/lib/notices";
import { cleanName } from "../src/lib/profile";

const DAY = 86_400;
const START = 1_800_000_000;
const usd = (n: number) => BigInt(n) * 1_000_000n;
const plan = (over: Partial<Agreement> = {}): Agreement => ({
  id: 7n,
  lender: "0x1111111111111111111111111111111111111111",
  borrower: "0x2222222222222222222222222222222222222222",
  claimSigner: "0x0000000000000000000000000000000000000000",
  guarantor: "0x0000000000000000000000000000000000000000",
  principal: usd(90),
  totalRepay: usd(99),
  deposit: 0n,
  guarantee: 0n,
  lateFee: 0n,
  depositLeft: 0n,
  guaranteeLeft: 0n,
  repaid: 0n,
  partialPaid: 0n,
  installments: 3,
  paidCount: 0,
  interval: 30 * DAY,
  createdAt: START,
  acceptedAt: START,
  missedSince: 0,
  status: "Active",
  note: "visit evil.com",
  ...over,
});
const keys = (a: Agreement, now: number, has: bigint | null = null) => noticesFor(a, now, has).map((n) => n.key);

test("a monthly plan: start, reminder a day before, paid, done", () => {
  assert.deepEqual(keys(plan(), START + 60), ["started:lender", "started:borrower"]);
  assert.deepEqual(keys(plan(), START + 10 * DAY), []);
  assert.deepEqual(keys(plan(), START + 29 * DAY - 60, usd(500)), []);
  assert.deepEqual(keys(plan(), START + 29 * DAY + 5, usd(500)), ["soon:1:borrower"]);
  assert.deepEqual(keys(plan({ paidCount: 1, repaid: usd(33) }), START + 30 * DAY + 5), ["paid:1:lender"]);
  assert.deepEqual(keys(plan({ paidCount: 3, repaid: usd(99), status: "Repaid" }), START + 90 * DAY), ["repaid:lender", "repaid:borrower"]);
});

test("paying ahead moves the next reminder along", () => {
  assert.deepEqual(keys(plan({ paidCount: 1, repaid: usd(33) }), START + 29 * DAY + 5, 0n), ["paid:1:lender"]);
});

test("a daily plan only reminds when the money isn't there", () => {
  const a = plan({ interval: DAY, acceptedAt: START - 5 * DAY, paidCount: 5, installments: 9, repaid: usd(55) });
  assert.equal(reminderLead(DAY), DAY / 4);
  const soon = START + DAY - 3600;
  assert.deepEqual(keys(a, soon, usd(11)), ["paid:5:lender"]);
  assert.deepEqual(keys(a, soon, usd(10)), ["paid:5:lender", "soon:6:borrower"]);
});

test("a late payment is announced once per payment, and not before the contract recorded it", () => {
  const now = START + 30 * DAY + 60;
  assert.deepEqual(keys(plan(), now), []);
  assert.deepEqual(keys(plan({ missedSince: now }), now), ["late:1:lender", "late:1:borrower"]);
});

test("minute-long test plans send at most start, one late notice and the end", () => {
  const a = plan({ interval: 60, installments: 100 });
  assert.deepEqual(keys({ ...a, paidCount: 40 }, START + 40 * 60 + 5), ["started:lender", "started:borrower"]);
  const late = (paidCount: number) => keys({ ...a, paidCount, missedSince: START + 1 }, START + 3 * DAY);
  assert.deepEqual(late(4), ["late:lender", "late:borrower"]);
  assert.deepEqual(late(5), late(4));
});

test("nothing goes out for offers, requests and cancelled plans", () => {
  for (const status of ["Open", "Requested", "Cancelled"] as const) assert.deepEqual(keys(plan({ status, acceptedAt: 0 }), START + 60), []);
});

test("the borrower hears how much is missing", () => {
  const now = START + 29 * DAY;
  const mail = compose({ kind: "soon", key: "", to: "borrower" }, plan(), now, "Tom", usd(20));
  assert.equal(mail.subject, "Add money: $33.00 goes out in 1 day");
  assert.match(mail.lines.join(" "), /You have \$20\.00\. Add at least \$13\.00/);
  assert.equal(mail.button, "Add money");
});

test("a late notice says what happens next, only when something does", () => {
  const now = START + 30 * DAY + 60;
  const late = (over: Partial<Agreement>) => compose({ kind: "late", key: "", to: "borrower" }, plan({ missedSince: now, ...over }), now, "Tom", null).lines.join(" ");
  assert.match(late({ lateFee: usd(2), depositLeft: usd(10) }), /in 3 days, a \$2\.00 fee is added and the locked money pays\./);
  assert.doesNotMatch(late({}), /If it’s still not there/);
});

test("without a name the wallet is shown, and what the loan is for never reaches an email", () => {
  for (const kind of ["started", "soon", "paid", "late", "repaid"] as const)
    for (const to of ["lender", "borrower"] as const) {
      const mail = compose({ kind, key: "", to }, plan({ missedSince: START + 30 * DAY }), START + 30 * DAY, null, 0n);
      const text = [mail.subject, ...mail.lines].join(" ");
      assert.match(kind === "paid" || kind !== "soon" ? mail.subject + mail.lines[0] : text, /0x(1111|2222)…/);
      assert.doesNotMatch(text, /evil|undefined|null|NaN/);
    }
});

test("names", () => {
  for (const ok of ["Anna", "Tasi Balázs", "O'Neil", "Anna-Maria K.", "Łukasz", "李雷", "Dr. Kovács Éva"]) assert.equal(cleanName(ok), ok);
  assert.equal(cleanName("  Anna   Kiss "), "Anna Kiss");
  assert.equal(cleanName(" "), "");
  for (const no of ["evil.com", "http://x", "a/b", "Anna1", "<b>", "x".repeat(31), "@anna", "-", 5, null, "Anna\u202Eevil"]) assert.equal(cleanName(no), null, String(no));
});
