"use client";

import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { PRIVY_APP_ID, chain } from "@/lib/chain";

/**
 * Privy waits 3 seconds for wallets that don't set window.ethereum, and its login window leaves them out if it is
 * opened before that. Announcements are synchronous, so by the time Privy is ready there is nothing left to wait for.
 */
function DetectWallets() {
  const { ready } = usePrivy();
  useEffect(() => {
    if (ready) window.dispatchEvent(new Event("ethereum#initialized"));
  }, [ready]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 2_000 } } }),
  );

  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        appearance: {
          theme: "light",
          accentColor: "#552cb7",
          landingHeader: "Hop in",
          loginMessage: "We make the wallet for you.",
          walletChainType: "ethereum-only",
          walletList: ["detected_ethereum_wallets", "metamask", "coinbase_wallet", "base_account", "rainbow", "wallet_connect"],
        },
        loginMethods: ["email", "google", "wallet"],
        defaultChain: chain,
        supportedChains: [chain],
        embeddedWallets: {
          ethereum: { createOnLogin: "users-without-wallets" },
          // Usora shows its own plain-language review screen before every action.
          showWalletUIs: false,
        },
      }}
    >
      <DetectWallets />
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </PrivyProvider>
  );
}
