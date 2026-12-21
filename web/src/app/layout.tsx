import type { Metadata, Viewport } from "next";
import { Dela_Gothic_One, Lexend } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Shell } from "@/components/Shell";
import "./globals.css";

const lexend = Lexend({ variable: "--font-lexend", subsets: ["latin"] });
const dela = Dela_Gothic_One({ variable: "--font-dela", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "Usora",
  description: "Send money. Get it back in payments, automatically.",
};

export const viewport: Viewport = { themeColor: "#ffc567", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${lexend.variable} ${dela.variable} antialiased`}>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
