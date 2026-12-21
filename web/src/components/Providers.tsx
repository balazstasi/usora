"use client";

import { PrivyProvider } from "@privy-io/react-auth";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { chain } from "@/lib/chain";

// Public client id (not a secret); override per environment if needed.
const APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "cmxxni4fq02e90il577xln3zm";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 2_000 } } }),
  );

  return (
    <PrivyProvider
      appId={APP_ID}
      config={{
        appearance: {
          theme: "light",
          accentColor: "#1f4d3a",
          landingHeader: "Sign in to Usora",
          loginMessage: "No crypto experience needed. We'll set up a wallet for you.",
          walletChainType: "ethereum-only",
          walletList: ["detected_ethereum_wallets", "metamask", "coinbase_wallet", "base_account"],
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
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </PrivyProvider>
  );
}
