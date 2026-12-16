"use client";

import React, { useState } from "react";
import { ethers } from "ethers";
import { CheckCircle2, Coins, ExternalLink, KeyRound, ShieldCheck, Wallet } from "lucide-react";
import { ZAMA_BSC_CONFIG, bscTxUrl, shortHex } from "@/lib/oblivion";

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

const USDC_ABI = [
  "function mint(address to, uint256 amount) external",
  "function approve(address spender, uint256 amount) external returns (bool)",
];
const CUSDC_ABI = [
  "function wrap(address to, uint256 amount) external",
  "function setOperator(address operator, uint48 until) external",
];
const CWBNB_ABI = [
  "function faucetMint(uint64 amount) external",
  "function setOperator(address operator, uint48 until) external",
];

interface Props {
  onInspectAddress: (addr: string) => void;
}

export default function MetaMaskWalletBar({ onInspectAddress }: Props) {
  const [account, setAccount] = useState<string>("");
  const [chainId, setChainId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [lastTx, setLastTx] = useState<string>("");
  const [errMsg, setErrMsg] = useState<string>("");

  const ensureBscTestnet = async () => {
    if (!window.ethereum) {
      throw new Error("MetaMask / EVM wallet not detected. You can still use the Zero-Wallet Gasless Judge Mode below!");
    }
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x61" }],
      });
    } catch (e: unknown) {
      const code = (e as { code?: number })?.code;
      if (code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: "0x61",
              chainName: "BNB Smart Chain Testnet",
              nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
              rpcUrls: ["https://data-seed-prebsc-1-s1.bnbchain.org:8545"],
              blockExplorerUrls: ["https://testnet.bscscan.com"],
            },
          ],
        });
      } else {
        throw e;
      }
    }
  };

  const connectWallet = async () => {
    setErrMsg("");
    setStatusMsg("");
    setBusy("connect");
    try {
      if (!window.ethereum) {
        throw new Error("No browser wallet detected — use the Zero-Wallet Gasless Desk below without MetaMask!");
      }
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      await ensureBscTestnet();
      const provider = new ethers.BrowserProvider(window.ethereum);
      const net = await provider.getNetwork();
      const addr = accounts[0];
      setAccount(addr);
      setChainId(Number(net.chainId));
      setStatusMsg(`Connected ${shortHex(addr, 6, 4)} on BSC Testnet (Chain ID ${Number(net.chainId)})`);
      onInspectAddress(addr);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const handleMintWrapCusdc = async () => {
    setErrMsg("");
    setLastTx("");
    setBusy("cusdc");
    try {
      await ensureBscTestnet();
      const provider = new ethers.BrowserProvider(window.ethereum!);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      const usdc = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.usdcMock, USDC_ABI, signer);
      const cusdc = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock, CUSDC_ABI, signer);

      setStatusMsg("Step 1/3: Minting 1,000 USDCMock…");
      const tx1 = await usdc.mint(addr, 1_000_000_000n);
      await tx1.wait();

      setStatusMsg("Step 2/3: Approving Zama Official cUSDCMock wrapper…");
      const tx2 = await usdc.approve(ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock, 1_000_000_000n);
      await tx2.wait();

      setStatusMsg("Step 3/3: Wrapping 1,000 USDCMock -> Confidential ERC-7984 cUSDCMock…");
      const tx3 = await cusdc.wrap(addr, 1_000_000_000n);
      await tx3.wait();

      setLastTx(tx3.hash);
      setStatusMsg("Wrapped 1,000 official Zama cUSDCMock into your wallet!");
      onInspectAddress(addr);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const handleFaucetCwbnb = async () => {
    setErrMsg("");
    setLastTx("");
    setBusy("cwbnb");
    try {
      await ensureBscTestnet();
      const provider = new ethers.BrowserProvider(window.ethereum!);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      const cwbnb = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cBase_cWBNB, CWBNB_ABI, signer);

      setStatusMsg("Minting 5.00 confidential cWBNB (ERC-7984) via public testnet faucet…");
      const tx = await cwbnb.faucetMint(5_000_000n);
      await tx.wait();
      setLastTx(tx.hash);
      setStatusMsg("Minted 5.00 confidential cWBNB to your wallet!");
      onInspectAddress(addr);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const handleApproveOperators = async () => {
    setErrMsg("");
    setLastTx("");
    setBusy("op");
    try {
      await ensureBscTestnet();
      const provider = new ethers.BrowserProvider(window.ethereum!);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
      const until = Math.floor(Date.now() / 1000) + 86400 * 365;

      const cusdc = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock, CUSDC_ABI, signer);
      const cwbnb = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.cBase_cWBNB, CWBNB_ABI, signer);

      setStatusMsg("Step 1/2: Setting OblivionPool as ERC-7984 operator on cUSDCMock…");
      const tx1 = await cusdc.setOperator(poolAddr, until);
      await tx1.wait();

      setStatusMsg("Step 2/2: Setting OblivionPool as ERC-7984 operator on cWBNB…");
      const tx2 = await cwbnb.setOperator(poolAddr, until);
      await tx2.wait();

      setLastTx(tx2.hash);
      setStatusMsg("Approved OblivionPool as ERC-7984 operator on both confidential tokens!");
      onInspectAddress(addr);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mb-6 rounded-2xl border border-slate-800 bg-[#0e1118] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/10">
            <Wallet className="h-4 w-4 text-amber-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">Non-Custodial MetaMask Wallet (BSC Testnet)</span>
              {account && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                  {shortHex(account, 6, 4)} · Chain {chainId}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Optional self-service faucet &amp; ERC-7984 wrapper for your own wallet (or use Zero-Wallet Gasless Mode below).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!account ? (
            <button
              type="button"
              onClick={connectWallet}
              disabled={busy !== ""}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-50"
            >
              <Wallet className="h-3.5 w-3.5" />
              {busy === "connect" ? "Connecting…" : "Connect MetaMask (Chain 97)"}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleMintWrapCusdc}
                disabled={busy !== ""}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                <Coins className="h-3.5 w-3.5" />
                {busy === "cusdc" ? "Wrapping…" : "1. Mint & Wrap 1,000 cUSDCMock"}
              </button>
              <button
                type="button"
                onClick={handleFaucetCwbnb}
                disabled={busy !== ""}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {busy === "cwbnb" ? "Minting…" : "2. Faucet 5 cWBNB"}
              </button>
              <button
                type="button"
                onClick={handleApproveOperators}
                disabled={busy !== ""}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {busy === "op" ? "Approving…" : "3. Approve ERC-7984 Operators"}
              </button>
            </>
          )}
        </div>
      </div>

      {(statusMsg || errMsg) && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            errMsg
              ? "border-rose-500/30 bg-rose-950/20 text-rose-200"
              : "border-emerald-500/30 bg-emerald-950/20 text-emerald-200"
          }`}
        >
          <span className="flex items-center gap-1.5">
            {!errMsg && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
            {errMsg || statusMsg}
          </span>
          {lastTx && (
            <a
              href={bscTxUrl(lastTx)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-cyan-300 hover:underline"
            >
              Verify TX <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
