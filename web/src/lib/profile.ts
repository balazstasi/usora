/** `owned`: whether the wallet in use is known to be mine, so my name can show up next to it. */
export type Profile = { name: string | null; email: string | null; reminders: boolean; owned: boolean };

export const NAME_MAX = 30;

/**
 * A tidy name, "" to remove it, or null when it can't be used. Names end up in emails to other people, so they
 * must not be able to look like a link: no digits, slashes, or dots inside a word.
 */
export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name) return "";
  return [...name].length <= NAME_MAX && /^\p{L}(?:[\p{L}\p{M} '’-]|\.(?= |$))*$/u.test(name) ? name : null;
}

/** What somebody signs to show that a wallet Privy doesn't know is theirs. Moves no money. */
export const walletProof = (user: string, address: string) =>
  `This is my wallet, show my Usora name on it.\n\nWallet: ${address.toLowerCase()}\nAccount: ${user}`;
