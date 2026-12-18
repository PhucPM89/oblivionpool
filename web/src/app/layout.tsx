import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OblivionPool v3.4 — Encrypted-Direction FHE CoW Dark Pool on BNB Chain",
  description:
    "Red-Team Hardened Multi-Party CoW Netting Dark Pool & Hidden LP Inventory Engine powered by Zama Protocol (FHEVM) + OpenZeppelin ERC-7984 on BNB Smart Chain Testnet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased selection:bg-amber-400/30 selection:text-amber-200">
        {children}
      </body>
    </html>
  );
}
