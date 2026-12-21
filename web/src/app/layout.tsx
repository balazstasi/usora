import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import "./globals.css";

const body = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });
const display = Instrument_Serif({ variable: "--font-display", subsets: ["latin"], weight: "400" });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Usora: lend now, get paid back on schedule",
  description:
    "Send money to someone you trust with a built-in payback plan. They accept the terms, installments come back to you automatically.",
};

export const viewport: Viewport = { themeColor: "#f5f1e8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable} antialiased`}>
      <body className="paper-grain min-h-dvh">
        <Providers>
          <Header />
          <main className="mx-auto w-full max-w-5xl px-5 pb-24 pt-6 sm:px-8">{children}</main>
          <footer className="mx-auto max-w-5xl px-5 pb-10 text-xs text-ink-faint sm:px-8">
            Usora is a testnet prototype on Base Sepolia. Test dollars have no value.
          </footer>
        </Providers>
      </body>
    </html>
  );
}
