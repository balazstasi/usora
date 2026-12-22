"use client";

import { useConnectWallet, useCreateWallet, useGuestAccounts, usePrivy, useWallets } from "@privy-io/react-auth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Address, Hash } from "viem";
import { tusdAbi } from "@/lib/abi";
import { REAL_MONEY, TOKEN, USORA_ADDRESS, publicClient } from "@/lib/chain";
import { shortAddr } from "@/lib/format";
import { sendTx, topUp, usdBalance, type WalletClient } from "@/lib/wallet";

// Shared across every component using the hook, so a session only auto-tops-up once.
const autoDripped = new Set<string>();

// Which of your wallets Usora uses on this device. Empty means the one you signed in with.
const PICKED = "usora:wallet";
const listeners = new Set<() => void>();
export function pickWallet(address: string | null) {
  if (address) localStorage.setItem(PICKED, address.toLowerCase());
  else localStorage.removeItem(PICKED);
  listeners.forEach((l) => l());
}
const usePicked = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => localStorage.getItem(PICKED),
    () => null,
  );

/** Everything the UI needs about "me": who I am, my wallet, my balances, and a way to send transactions. */
export function useUsora() {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const { createGuestAccount } = useGuestAccounts();
  const { connectWallet } = useConnectWallet();
  const qc = useQueryClient();
  const picked = usePicked();

  // Never fall back to some other connected wallet: that would silently move a different person's money.
  const address = (authenticated ? (picked ?? user?.wallet?.address) : undefined) as Address | undefined;
  const wallet = useMemo(() => wallets.find((w) => w.address.toLowerCase() === address?.toLowerCase()), [wallets, address]);
  /** Known, but its app or extension isn't connected to this browser right now. */
  const disconnected = walletsReady && !!address && !wallet;

  // Guest accounts don't go through the modal, so make sure everyone ends up with a wallet.
  const creating = useRef(false);
  useEffect(() => {
    if (!ready || !authenticated || !walletsReady || creating.current) return;
    if (!user?.wallet) {
      creating.current = true;
      createWallet().catch(() => (creating.current = false));
    }
  }, [ready, authenticated, walletsReady, user?.wallet, createWallet]);

  const balances = useQuery({
    queryKey: ["balances", address],
    enabled: !!address,
    refetchInterval: 4_000,
    queryFn: async () => {
      const [eth, usd] = await Promise.all([publicClient.getBalance({ address: address! }), usdBalance(address!)]);
      return { eth, usd };
    },
  });

  // Testnet: gas + starter play money once per session. With real money, gas is only topped up when needed.
  const drip = useCallback(
    async (opts: { force?: boolean } = {}) => {
      if (!address) return null;
      try {
        return await topUp(address, { ...opts, token: await getAccessToken() });
      } finally {
        qc.invalidateQueries({ queryKey: ["balances", address] });
      }
    },
    [address, qc, getAccessToken],
  );
  useEffect(() => {
    if (!REAL_MONEY && address && !autoDripped.has(address)) {
      autoDripped.add(address);
      drip().catch(() => {});
    }
  }, [address, drip]);

  /** Make sure there's gas, run `send`, wait for the receipt. */
  const runTx = useCallback(
    async (send: (client: WalletClient) => Promise<Hash>) => {
      if (!address) throw new Error("Sign in first.");
      if (!wallet) {
        if (!walletsReady) throw new Error("Your wallet is still loading, try again in a second.");
        connectWallet();
        throw new Error(`Connect ${shortAddr(address)} in your wallet app, then try again.`);
      }
      const hash = await sendTx(wallet, send, await getAccessToken());
      qc.invalidateQueries();
      return hash;
    },
    [address, wallet, walletsReady, connectWallet, getAccessToken, qc],
  );

  /** Let Usora move `amount` more, on top of what other plans still need. */
  const authorise = useCallback(
    async (amount: bigint) => {
      if (!address) throw new Error("Sign in first.");
      const allowance = await publicClient.readContract({
        address: TOKEN.address,
        abi: tusdAbi,
        functionName: "allowance",
        args: [address, USORA_ADDRESS],
      });
      await runTx((c) => c.writeContract({ address: TOKEN.address, abi: tusdAbi, functionName: "approve", args: [USORA_ADDRESS, allowance + amount] }));
    },
    [address, runTx],
  );

  const displayName =
    user?.email?.address ?? user?.google?.email ?? (user?.wallet?.walletClientType === "privy" ? "Guest" : undefined);

  return {
    ready,
    authenticated,
    user,
    login,
    logout: useCallback(() => {
      pickWallet(null);
      return logout();
    }, [logout]),
    loginAsGuest: createGuestAccount,
    address,
    wallet,
    wallets,
    disconnected,
    connectWallet,
    displayName,
    balances: balances.data,
    drip,
    runTx,
    authorise,
  };
}
