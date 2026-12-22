import { formatUnits, parseUnits } from "viem";
import { REAL_MONEY, TOKEN } from "./chain";

export function money(amount: bigint, opts: { sign?: boolean } = {}) {
  const n = Number(formatUnits(amount, TOKEN.decimals));
  const s = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${opts.sign && amount > 0n ? "+" : ""}$${s}`;
}

export function parseMoney(input: string): bigint | null {
  const clean = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,6})?$/.test(clean)) return null;
  try {
    return parseUnits(clean, TOKEN.decimals);
  } catch {
    return null;
  }
}

export const INTERVALS = [
  { seconds: 60, label: "Every minute", chip: "1 min" },
  { seconds: 300, label: "Every 5 minutes", chip: "5 min" },
  { seconds: 86_400, label: "Every day", chip: "Day" },
  { seconds: 604_800, label: "Every week", chip: "Week" },
  { seconds: 2_592_000, label: "Every 30 days", chip: "30 days" },
] as const;

/** Minute-long plans are for trying things out. */
export const PLAN_INTERVALS = INTERVALS.filter((i) => !REAL_MONEY || i.seconds >= 86_400);

export function duration(seconds: number) {
  const [n, unit] = seconds >= 86_400 ? [seconds / 86_400, "day"] : seconds >= 3_600 ? [seconds / 3_600, "hour"] : [seconds / 60, "minute"];
  return `${Math.round(n)} ${unit}${Math.round(n) === 1 ? "" : "s"}`;
}

export function intervalLabel(seconds: number) {
  const hit = INTERVALS.find((i) => i.seconds === seconds);
  if (hit) return hit.label.toLowerCase();
  if (seconds % 86_400 === 0) return `every ${seconds / 86_400} days`;
  if (seconds % 3_600 === 0) return `every ${seconds / 3_600} hours`;
  return `every ${Math.round(seconds / 60)} minutes`;
}

export function shortAddr(a?: string) {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

export function dateTime(unixSeconds: number, withSeconds = false) {
  const d = new Date(unixSeconds * 1000);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
  });
}

export function relative(unixSeconds: number, nowSeconds: number) {
  const diff = unixSeconds - nowSeconds;
  const abs = Math.abs(diff);
  const fmt = (v: number, u: string) => `${v} ${u}${v === 1 ? "" : "s"}`;
  let txt: string;
  if (abs < 60) txt = fmt(Math.max(1, Math.round(abs)), "second");
  else if (abs < 3600) txt = fmt(Math.round(abs / 60), "minute");
  else if (abs < 86_400) txt = fmt(Math.round(abs / 3600), "hour");
  else txt = fmt(Math.round(abs / 86_400), "day");
  return diff >= 0 ? `in ${txt}` : `${txt} ago`;
}

export function errorMessage(e: unknown): string {
  const anyE = e as { shortMessage?: string; message?: string; cause?: { reason?: string } };
  const raw = anyE?.cause?.reason || anyE?.shortMessage || anyE?.message || String(e);
  const all = `${raw} ${anyE?.message ?? ""}`;
  if (/user rejected|denied|rejected the request/i.test(raw)) return "You cancelled the request.";
  if (/BorrowerIsLate/.test(all)) return "A payment on another plan is late. Catch up first.";
  if (/NeedsGuarantor/.test(all)) return "This still needs a guarantor.";
  if (/Expired/.test(all)) return "This is more than 14 days old. Make a new one.";
  if (/AllowanceTooLow/.test(all)) return "The payback permission is too low. Don’t lower the amount in your wallet.";
  if (/429|too many requests|rate limit/i.test(all)) return "The network is busy. Try again in a moment.";
  if (/insufficient funds|exceeds the balance of the account|gas required exceeds allowance/i.test(raw))
    return REAL_MONEY ? "Your wallet needs a little ETH on Base for network fees." : "Not enough gas money yet. Give it a few seconds and try again.";
  return raw.split("\n")[0].slice(0, 220);
}

/** Font size (px) that keeps a display-font number inside `width` px. */
export const fit = (text: string, width: number, max: number) => Math.min(max, Math.floor(width / (Math.max(1, text.length) * 0.72)));
