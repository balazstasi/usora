import "server-only";
import { createWalletClient, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, transport } from "./chain";

let client: ReturnType<typeof makeClient> | null = null;

function makeClient() {
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk) throw new Error("RELAYER_PRIVATE_KEY is not configured");
  return createWalletClient({ account: privateKeyToAccount(pk), chain, transport });
}

export function relayer() {
  client ??= makeClient();
  return client;
}

// One relayer key, so serialise sends within an instance to avoid nonce clashes.
let queue: Promise<unknown> = Promise.resolve();
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

const RETRY = /nonce|replacement|underpriced|429|too many requests|rate limit/i;

/** Retry when another instance used our nonce, or the RPC turned us away. Neither got as far as the chain. */
export async function send(fn: () => Promise<Hash>): Promise<Hash> {
  return serial(async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        if (attempt === 4 || !RETRY.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  });
}
