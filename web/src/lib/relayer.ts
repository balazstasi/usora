import "server-only";
import { createWalletClient, http, type Hash, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { RPC_URL, chain } from "./chain";

let client: ReturnType<typeof makeClient> | null = null;

function makeClient() {
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk) throw new Error("RELAYER_PRIVATE_KEY is not configured");
  return createWalletClient({ account: privateKeyToAccount(pk), chain, transport: http(RPC_URL, { retryCount: 2 }) });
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

/** Retry once on a nonce race with another instance. */
export async function send(fn: () => Promise<Hash>): Promise<Hash> {
  return serial(async () => {
    try {
      return await fn();
    } catch (e) {
      if (/nonce|replacement|underpriced/i.test(String(e))) {
        await new Promise((r) => setTimeout(r, 1500));
        return fn();
      }
      throw e;
    }
  });
}
