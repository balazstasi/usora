"use client";

import { useCreateWallet, useGuestAccounts, usePrivy, useWallets } from "@privy-io/react-auth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { createWalletClient, custom, type Address, type Hash } from "viem";
import { tusdAbi } from "@/lib/abi";
import { TUSD_ADDRESS, chain, publicClient } from "@/lib/chain";

// Shared across every component using the hook, so a session only auto-tops-up once.
const autoDripped = new Set<string>();

const MIN_GAS_WEI = 20_000_000_000_000n; // 0.00002 ETH ≈ dozens of Base Sepolia transactions

/** Everything the UI needs about "me": who I am, my wallet, my balances, and a way to send transactions. */
export function useUsora() {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { createGuestAccount } = useGuestAccounts();
  const qc = useQueryClient();

  const primary = user?.wallet?.address?.toLowerCase();
  const wallet = useMemo(
    () =>
      wallets.find((w) => w.address.toLowerCase() === primary) ??
      wallets.find((w) => w.walletClientType === "privy") ??
      wallets[0],
    [wallets, primary],
  );
  const address = (wallet?.address ?? user?.wallet?.address) as Address | undefined;

  // Guest accounts don't go through the modal, so make sure everyone ends up with a wallet.
  const creating = useRef(false);
  useEffect(() => {
    if (!ready || !authenticated || !walletsReady || creating.current) return;
    if (!user?.wallet && wallets.length === 0) {
      creating.current = true;
      createWallet().catch(() => (creating.current = false));
    }
  }, [ready, authenticated, walletsReady, user?.wallet, wallets.length, createWallet]);

  const balances = useQuery({
    queryKey: ["balances", address],
    enabled: !!address,
    refetchInterval: 4_000,
    queryFn: async () => {
      const [eth, usd] = await Promise.all([
        publicClient.getBalance({ address: address! }),
        publicClient.readContract({ address: TUSD_ADDRESS, abi: tusdAbi, functionName: "balanceOf", args: [address!] }),
      ]);
      return { eth, usd: usd as bigint };
    },
  });

  // Top up gas + starter test dollars once per session for every signed-in wallet.
  const drip = useCallback(
    async (opts: { force?: boolean } = {}) => {
      if (!address) return null;
      const res = await fetch("/api/drip", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, wantDollars: opts.force ?? false }),
      });
      const json = (await res.json()) as { ok: boolean; gasTx?: Hash; mintTx?: Hash; error?: string; note?: string };
      const txs = [json.gasTx, json.mintTx].filter(Boolean) as Hash[];
      await Promise.all(txs.map((hash) => publicClient.waitForTransactionReceipt({ hash })));
      qc.invalidateQueries({ queryKey: ["balances", address] });
      if (!json.ok) throw new Error(json.error || "Faucet unavailable");
      return json;
    },
    [address, qc],
  );
  useEffect(() => {
    if (address && !autoDripped.has(address)) {
      autoDripped.add(address);
      drip().catch(() => {});
    }
  }, [address, drip]);

  const getWalletClient = useCallback(async () => {
    if (!wallet) throw new Error("Your wallet is still loading, try again in a second.");
    if (Number(wallet.chainId.split(":").pop()) !== chain.id) await wallet.switchChain(chain.id);
    const provider = await wallet.getEthereumProvider();
    return createWalletClient({ account: wallet.address as Address, chain, transport: custom(provider) });
  }, [wallet]);

  /** Make sure there's gas, run `send`, wait for the receipt. */
  const runTx = useCallback(
    async (send: (client: Awaited<ReturnType<typeof getWalletClient>>) => Promise<Hash>) => {
      if (!address) throw new Error("Sign in first.");
      const eth = await publicClient.getBalance({ address });
      if (eth < MIN_GAS_WEI) {
        await drip();
        // Another tab or component may have the top-up in flight; wait for it to land.
        for (let i = 0; i < 20 && (await publicClient.getBalance({ address })) < MIN_GAS_WEI; i++) {
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      const client = await getWalletClient();
      const hash = await send(client);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction failed on-chain.");
      qc.invalidateQueries();
      return hash;
    },
    [address, drip, getWalletClient, qc],
  );

  const displayName =
    user?.email?.address ?? user?.google?.email ?? (user?.wallet?.walletClientType === "privy" ? "Guest" : undefined);

  return {
    ready,
    authenticated,
    user,
    login,
    logout,
    loginAsGuest: createGuestAccount,
    address,
    wallet,
    isEmbedded: wallet?.walletClientType === "privy",
    displayName,
    balances: balances.data,
    drip,
    runTx,
  };
}
