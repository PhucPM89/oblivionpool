import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "OblivionPool v7.0 — Confidential FHE Call-Auction Dark Pool & AI-Agent Guard",
  description:
    "Clear the dark pool. Govern AI agents. Reveal zero direction. O(5) uniform clearing price, encrypted Avellaneda-Stoikov LP skew, homomorphic VPIN dynamic LVR fee escalator, and zero-address-graph stealth claims on Zama FHEVM + BNB Chain.",
  icons: { icon: "/icon.svg", shortcut: "/icon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased bg-[#080708] text-white selection:bg-[#c89b3c]/30 selection:text-amber-100">
        {children}
      </body>
    </html>
  );
}
