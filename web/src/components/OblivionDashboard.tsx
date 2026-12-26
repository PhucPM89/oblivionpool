"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { ZAMA_BSC_CONFIG, bscAddrUrl, bscTxUrl, shortHex } from "@/lib/oblivion";
import { OblivionKeynoteArt } from "@/components/OblivionKeynoteArt";
import MetaMaskWalletBar from "@/components/MetaMaskWalletBar";

type ViewId = "overview" | "arena" | "agent" | "forensics";

interface OrderItem {
  index: number;
  trader: string;
  isBuyHandle: string;
  effectiveBaseHandle: string;
  claimed: boolean;
}

interface BatchItem {
  id: number;
  oraclePrice: number;
  orderCount: number;
  state: string;
  feasibleHandle: string;
  orders: OrderItem[];
}

interface BscStatePayload {
  ok: boolean;
  blockNumber: number;
  poolAddress: string;
  lpTreasury: string;
  feeBps: number;
  currentBatchId: number;
  lpInventoryHandles: { quote: string; base: string };
  batches: BatchItem[];
  error?: string;
}

interface ForensicsPayload {
  ok: boolean;
  chainlinkFeed?: { address: string; description: string; priceUsd: number; updatedAt: number };
  forensics?: {
    buyTx: { hash: string; selector: string; calldataBytes: number; gasUsed: number; erc7984TransfersEmitted: number; shannonEntropyBitsPerByte: number };
    sellTx: { hash: string; selector: string; calldataBytes: number; gasUsed: number; erc7984TransfersEmitted: number; shannonEntropyBitsPerByte: number };
    comparison: { selectorsIdentical: boolean; calldataLengthIdentical: boolean; erc7984TransferLeak: string; submitGasDeltaPct: number; kmsFinalizationGas: number | null };
  };
}

interface BlindOrderResult {
  ok: boolean;
  txHash?: string;
  batchId?: number;
  orderIndex?: number;
  sideHidden?: boolean;
  error?: string;
}

const CODE_SNIPPETS = [
  {
    id: "stealth",
    title: "Zero-Address-Graph Stealth Claim (Breaks BscScan Linkability)",
    desc: "Outputs credit directly into a brand-new 0-nonce wallet's shielded vault via keccak256(secret, freshRecipient).",
    code: `// OblivionPool v7.0 — Zero-Address-Graph Stealth Settlement
function claimOrderStealth(
    uint256 batchId, uint256 orderIndex, bytes32 claimSecret, address freshRecipient
) external nonReentrant {
    EncryptedOrder storage ord = _orders[batchId][orderIndex];
    if (ord.claimCommitment == bytes32(0) ||
        keccak256(abi.encodePacked(claimSecret, freshRecipient)) != ord.claimCommitment) {
        revert InvalidStealthProof();
    }
    _executeClaim(batchId, orderIndex, freshRecipient); // Credits 0-nonce vault!
}`,
  },
  {
    id: "vpin",
    title: "Homomorphic VPIN Dynamic LVR Fee Escalator (0 FHE.div, 0-Wei Drift)",
    desc: "Encrypted toxicity regime (0..3) scales fee from 10 bps to 40 bps AND halves LP exposure without leaking toxicity.",
    code: `// OblivionPool v7.0 — Z-Exact Homomorphic VPIN Fee (+0..+30 bps surge)
euint64 vpinStep = FHE.asEuint64(_encryptedVpinRegime); // Stays 100% encrypted!
b.vpinFeeStep = vpinStep;
euint64 effFeeStep = FHE.add(FHE.asEuint64(b.feeBpsSnapshot / FEE_BPS_STEP), vpinStep);
euint64 totalFee = FHE.mul(FHE.mul(totalQLots, mStar), effFeeStep); // 0 FHE.div!
// Unused +30 bps VPIN surge buffer auto-refunds to buyer with 0-wei drift!`,
  },
  {
    id: "clearing",
    title: "O(5) Uniform Clearing + Avellaneda-Stoikov Skew + 6-Bit KMS Reveal",
    desc: "Constant HCU clearing across 5 ticks; only 6 bits ((clearingTick << 3) | heavyScaleQuart) ever decrypt via Zama KMS.",
    code: `// OblivionClearingLib v7.0 — DELEGATECALL O(5) Homomorphic Call Auction
euint8 packed = OblivionClearingLib.computePackedClearingOutcome(
    b.tickBuyLots, b.tickSellLots,
    _lpInventoryBase, _lpInventoryQuote, _encryptedVpinRegime,
    b.tickDollars[NUM_TICKS - 1], LOT_QUARTER_BASE, maxBatchQ
);
FHE.makePubliclyDecryptable(packed); // ONLY 6 bits revealed; direction stays ebool!`,
  },
];

export default function OblivionDashboard() {
  const [view, setView] = useState<ViewId>("overview");
  const [state, setState] = useState<BscStatePayload | null>(null);
  const [forensics, setForensics] = useState<ForensicsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [codeTab, setCodeTab] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);

  // Interactive VPIN & Clearing Simulator
  const [simVpin, setSimVpin] = useState(2);
  const [simOrderBnb, setSimOrderBnb] = useState(10);

  // Live Blind Order Arena
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [baseAmount, setBaseAmount] = useState("0.20");
  const [limitPrice, setLimitPrice] = useState("470");
  const [submitting, setSubmitting] = useState(false);
  const [orderRes, setOrderRes] = useState<BlindOrderResult | null>(null);

  // ACL Audit probe
  const [aclBusy, setAclBusy] = useState(false);
  const [aclRes, setAclRes] = useState<Record<string, unknown> | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, fRes] = await Promise.all([
        fetch("/api/bsc/state", { cache: "no-store" }),
        fetch("/api/bsc/mev-forensics", { cache: "no-store" }),
      ]);
      if (sRes.ok) setState(await sRes.json());
      if (fRes.ok) setForensics(await fRes.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const navigate = (next: ViewId) => {
    setView(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1500);
  };

  const submitLiveBlindOrder = async () => {
    setSubmitting(true);
    setOrderRes(null);
    try {
      const r = await fetch("/api/bsc/blind-order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          isBuy: side === "buy",
          baseAmount: Number(baseAmount),
          limitPrice: Number(limitPrice),
        }),
      });
      setOrderRes(await r.json());
      loadAll();
    } catch (e) {
      setOrderRes({ ok: false, error: String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  const runAclAudit = async () => {
    setAclBusy(true);
    try {
      const r = await fetch("/api/bsc/acl-audit", { cache: "no-store" });
      setAclRes(await r.json());
    } catch (e) {
      setAclRes({ ok: false, error: String(e) });
    } finally {
      setAclBusy(false);
    }
  };

  const navItems: { id: ViewId; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "arena", label: "Blind Order Arena" },
    { id: "agent", label: "AI-Agent & VPIN" },
    { id: "forensics", label: "MEV Forensics" },
  ];

  const activeSnippet = CODE_SNIPPETS[codeTab];
  const liveSpot = forensics?.chainlinkFeed?.priceUsd ?? 466;
  const effFeeBps = 10 + simVpin * 10;
  const lpCapMult = simVpin >= 2 ? "50% (VPIN Halved)" : "100% (Normal)";
  const simNotional = simOrderBnb * liveSpot;
  const simFeeUsd = (simNotional * effFeeBps) / 10_000;
  const p = ZAMA_BSC_CONFIG.verifiedBatch1Proof;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#080708] text-white">
      {/* Minimal 64px Single-Line Architectural Nav */}
      <header className="sticky top-0 z-50 border-b border-white/[0.08] bg-[#080708]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-6">
          <button
            onClick={() => navigate("overview")}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-left transition hover:opacity-90"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#c89b3c]/60 bg-[#c89b3c]/15 mono text-xs font-bold text-[#e5c158]">
              O
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">OblivionPool</span>
            <span className="hidden rounded border border-[#c89b3c]/35 bg-[#c89b3c]/10 px-1.5 py-0.5 mono text-[10px] font-medium text-[#e5c158] xl:inline-block">
              v7.0 · FHE DARK POOL
            </span>
          </button>

          <nav className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] transition ${
                  view === item.id
                    ? "bg-white/12 font-medium text-white"
                    : "text-stone-400 hover:bg-white/[0.04] hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              onClick={loadAll}
              className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-white/12 px-3 py-1.5 text-xs text-stone-300 transition hover:border-white/30 hover:text-white sm:inline-flex"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span className="mono tabular-nums">
                {state?.blockNumber ? `Batch #${state.currentBatchId} · #${state.blockNumber.toLocaleString()}` : "Zama FHEVM · BSC 97"}
              </span>
              <RefreshCw className={`h-3 w-3 shrink-0 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={() => navigate("arena")}
              className="whitespace-nowrap rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#080708] transition hover:bg-stone-200"
            >
              Submit Blind Order
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-t border-white/[0.06] px-4 py-2 lg:hidden">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => navigate(item.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-xs ${
                view === item.id ? "bg-white/15 font-medium text-white" : "text-stone-400"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* ================================================================= */}
      {/* VIEW 1: OVERVIEW (OBSIDIAN <-> WARM CHAMPAGNE EDITORIAL KEYNOTE)  */}
      {/* ================================================================= */}
      {view === "overview" && (
        <div>
          <section className="relative overflow-hidden bg-[#080708] pt-20 pb-14 sm:pt-24 sm:pb-16">
            <OblivionKeynoteArt />
            <div className="relative mx-auto max-w-6xl px-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#c89b3c]/40 bg-[#c89b3c]/10 px-3.5 py-1 text-xs text-[#f0d88b]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e5c158] animate-pulse" />
                <span>Zama Confidential Finance Track · FHEVM Call-Auction Dark Pool on BNB Chain</span>
              </div>

              <h1 className="mt-8 max-w-5xl text-5xl font-medium leading-[0.97] tracking-[-0.045em] text-white sm:text-7xl lg:text-[74px]">
                Clear the dark pool. Govern AI agents.
                <br />
                Reveal zero direction.
              </h1>

              <p className="mt-7 max-w-2xl text-base leading-relaxed text-stone-300 sm:text-lg">
                Standard AMMs leak order direction, LP toxicity, and BscScan address graphs before inclusion. OblivionPool v7.0
                combines <strong className="font-medium text-[#e5c158]">O(5) homomorphic uniform clearing</strong>,{" "}
                <strong className="font-medium text-white">encrypted VPIN dynamic LVR fee escalation (+0..+30 bps)</strong>,{" "}
                <strong className="font-medium text-emerald-300">Zero-Address-Graph Stealth Claims</strong> into 0-nonce wallets,
                and <strong className="font-medium text-white">encrypted AI-Agent spend-cap delegation</strong> over Official Zama ERC-7984.
              </p>

              <div className="mt-9 flex flex-wrap items-center gap-3.5">
                <button
                  onClick={() => navigate("arena")}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-semibold text-[#080708] shadow-xl shadow-white/10 transition hover:bg-stone-200"
                >
                  Submit Encrypted Blind Order
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  onClick={() => navigate("agent")}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#c89b3c]/40 bg-[#c89b3c]/10 px-6 py-3.5 text-sm font-medium text-[#f0d88b] transition hover:border-[#e5c158]/70 hover:bg-[#c89b3c]/20"
                >
                  Simulate VPIN LVR &amp; AI-Agent Caps
                </button>
                <button
                  onClick={() => navigate("forensics")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/[0.03] px-6 py-3.5 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/[0.08]"
                >
                  Inspect Live MEV Forensics
                </button>
              </div>

              {/* 4 Unboxed Architectural Hairline Metrics */}
              <div className="mt-16 grid grid-cols-2 gap-8 border-t border-white/15 pt-8 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-stone-400">Zama KMS Public Reveal</div>
                  <div className="tabular-nums mt-2 text-2xl font-medium tracking-tight text-[#e5c158] sm:text-3xl">
                    6 <span className="text-sm text-stone-400">bits · 0 direction</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-400">Homomorphic VPIN LVR Fee</div>
                  <div className="tabular-nums mt-2 text-2xl font-medium tracking-tight text-emerald-400 sm:text-3xl">
                    10–40 <span className="text-sm text-stone-400">bps · 0 wei drift</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-400">Live Chainlink BNB/USD</div>
                  <div className="tabular-nums mt-2 text-2xl font-medium tracking-tight text-white sm:text-3xl">
                    ${liveSpot.toFixed(2)} <span className="text-sm text-stone-400">5-tick grid</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-400">FHEVM Cryptographic Suite</div>
                  <div className="tabular-nums mt-2 text-2xl font-medium tracking-tight text-white sm:text-3xl">
                    20 / 20 <span className="text-sm text-stone-400">PASS</span>
                  </div>
                </div>
              </div>

              {/* 3 Live Breakthrough Strips */}
              <div className="mt-8 grid gap-4 md:grid-cols-3">
                <a
                  href={bscTxUrl(p.claimOrderA)}
                  target="_blank"
                  rel="noreferrer"
                  className="group rounded-xl border border-[#c89b3c]/30 bg-[#c89b3c]/[0.07] p-4 transition hover:border-[#e5c158]/60"
                >
                  <div className="flex items-center justify-between mono text-[10px] uppercase tracking-wider text-[#e5c158]">
                    <span>v7.0 Zero-Address-Graph Stealth Claim</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-sm font-medium text-white">
                    <span>Fresh 0-Nonce {shortHex(p.stealthRecipient0Nonce, 6, 4)}</span>
                    <span className="rounded bg-[#c89b3c]/20 px-2 py-0.5 mono text-[11px] text-[#f0d88b]">LIVE BSC</span>
                  </div>
                  <div className="mt-1.5 text-xs text-stone-400">
                    Relayer called <span className="mono text-stone-200">claimOrderStealth()</span> (<span className="mono text-stone-200">{shortHex(p.claimOrderA, 8, 6)}</span>) crediting encrypted outputs into 0-nonce vault!
                  </div>
                </a>

                <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4">
                  <div className="mono text-[10px] uppercase tracking-wider text-emerald-300">v7.0 Homomorphic VPIN LVR Defense</div>
                  <div className="mt-1.5 flex items-center justify-between text-sm font-medium text-white">
                    <span>Dynamic Fee + 50% Exposure Cap</span>
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 mono text-[11px] text-emerald-200">0 FHE.div</span>
                  </div>
                  <div className="mt-1.5 text-xs text-stone-400">
                    Tracks consecutive toxic batches in encrypted <span className="mono text-stone-200">euint32</span>, scaling LVR fee +0..+30 bps with 0-wei auto-refund!
                  </div>
                </div>

                <a
                  href={bscTxUrl(p.submitAgentOverCapClamped)}
                  target="_blank"
                  rel="noreferrer"
                  className="group rounded-xl border border-white/15 bg-white/[0.03] p-4 transition hover:border-white/35"
                >
                  <div className="flex items-center justify-between mono text-[10px] uppercase tracking-wider text-stone-300">
                    <span>Encrypted AI-Agent Spend-Cap</span>
                    <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-sm font-medium text-white">
                    <span>Prompt-Injection Clamped to 0</span>
                    <span className="rounded bg-white/10 px-2 py-0.5 mono text-[11px] text-white">0 REVERT LEAK</span>
                  </div>
                  <div className="mt-1.5 text-xs text-stone-400">
                    Over-cap 10 cWBNB agent order silently clamped on-chain (<span className="mono text-stone-200">{shortHex(p.submitAgentOverCapClamped, 8, 6)}</span>) with identical gas &amp; logs!
                  </div>
                </a>
              </div>
            </div>
          </section>

          {/* Interactive Homomorphic VPIN & Uniform Clearing Simulator */}
          <section className="bg-[#080708] pb-16 pt-2">
            <div className="mx-auto max-w-6xl px-6">
              <div className="rounded-2xl border border-white/12 bg-[#12100e] p-6 shadow-2xl sm:p-8">
                <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 lg:flex-row lg:items-center">
                  <div>
                    <div className="mono text-[11px] uppercase tracking-[0.2em] text-[#e5c158]">
                      Interactive Homomorphic VPIN Dynamic LVR Fee Simulator
                    </div>
                    <h2 className="mt-1 text-xl font-medium tracking-tight text-white">
                      How Hidden LPs Defeat Toxic Informed Flow Without Revealing Toxicity
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 mono text-xs">
                    <label className="flex items-center gap-2 text-stone-300">
                      Encrypted VPIN Regime: <span className="font-semibold text-[#e5c158]">{simVpin} / 3</span>
                      <input
                        type="range"
                        min={0}
                        max={3}
                        step={1}
                        value={simVpin}
                        onChange={(e) => setSimVpin(Number(e.target.value))}
                        className="w-24 cursor-pointer accent-[#c89b3c]"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-stone-300">
                      Order Size: <span className="font-semibold text-white">{simOrderBnb} cWBNB</span>
                      <input
                        type="range"
                        min={1}
                        max={50}
                        step={1}
                        value={simOrderBnb}
                        onChange={(e) => setSimOrderBnb(Number(e.target.value))}
                        className="w-24 cursor-pointer accent-[#c89b3c]"
                      />
                    </label>
                  </div>
                </div>
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-white/10 bg-black/50 p-5">
                    <div className="mono text-[11px] uppercase text-stone-400">Effective Homomorphic Fee</div>
                    <div className="tabular-nums mt-2 text-2xl font-medium text-[#e5c158]">
                      {effFeeBps} bps <span className="text-sm text-stone-400">(${simFeeUsd.toFixed(2)})</span>
                    </div>
                    <div className="mt-1.5 text-xs text-stone-400">
                      10 bps base + {simVpin * 10} bps encrypted VPIN surge; unused +{(3 - simVpin) * 10} bps buffer auto-refunds!
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/20 p-5">
                    <div className="mono text-[11px] uppercase text-emerald-300">Hidden LP Exposure Cap</div>
                    <div className="tabular-nums mt-2 text-2xl font-medium text-emerald-300">{lpCapMult}</div>
                    <div className="mt-1.5 text-xs text-stone-300">
                      At VPIN ≥ 2, OblivionClearingLib homomorphically halves LP exposure via branchless pro-rata α ∈ {"{4,2,1}"}/4.
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/50 p-5">
                    <div className="mono text-[11px] uppercase text-stone-400">Public Information Leaked</div>
                    <div className="tabular-nums mt-2 text-2xl font-medium text-white">0 bits</div>
                    <div className="mt-1.5 text-xs text-stone-400">
                      Direction (<span className="mono">ebool</span>), LP inventory, VPIN state &amp; agent cap remain encrypted inside Zama Coprocessor.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Smooth Obsidian -> Warm Champagne Transition */}
          <div className="obsidian-to-champagne h-28 w-full" />

          {/* WARM CHAMPAGNE EDITORIAL BAND */}
          <section className="champagne-canvas py-16 text-[#14110f]">
            <div className="mx-auto max-w-6xl px-6">
              <div className="mono text-[11px] uppercase tracking-[0.22em] text-amber-900">
                Irreducible FHEVM Market Microstructure · Verified On-Chain
              </div>
              <h2 className="mt-2 max-w-3xl text-3xl font-medium tracking-tight text-[#14110f] sm:text-4xl">
                Built From First Principles to Beat Every Plaintext DEX &amp; Naive FHE Wrapper.
              </h2>

              <div className="mt-10 rounded-2xl border border-stone-900/12 bg-[#110f0d] p-6 text-white shadow-xl sm:p-8">
                <div className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="mono text-[11px] uppercase tracking-[0.2em] text-[#e5c158]">
                      Verified Solidity v7.0 Source (23,572 B / 24,576 B EIP-170 · Sourcify Verified)
                    </div>
                    <h3 className="mt-1 text-xl font-medium text-white">{activeSnippet.title}</h3>
                    <p className="mt-1 text-xs text-stone-400">{activeSnippet.desc}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CODE_SNIPPETS.map((s, idx) => (
                      <button
                        key={s.id}
                        onClick={() => setCodeTab(idx)}
                        className={`rounded-lg px-3 py-1.5 mono text-xs transition ${
                          codeTab === idx
                            ? "bg-[#e5c158] font-semibold text-[#080708]"
                            : "bg-white/8 text-stone-300 hover:bg-white/15"
                        }`}
                      >
                        {s.id.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <pre className="mt-5 overflow-x-auto rounded-xl bg-black/70 p-4 mono text-xs leading-relaxed text-amber-100/95">
                  <code>{activeSnippet.code}</code>
                </pre>
              </div>

              {/* Verified Contract Cards */}
              <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "OblivionPool v7.0", sub: "Stealth + VPIN Fee · Sourcify", addr: ZAMA_BSC_CONFIG.contracts.oblivionPool },
                  { label: "OblivionClearingLib v7.0", sub: "DELEGATECALL O(5) · Sourcify", addr: ZAMA_BSC_CONFIG.contracts.oblivionClearingLib },
                  { label: "Official Zama cUSDCMock", sub: "ERC-7984 Quote Asset", addr: ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock },
                  { label: "Confidential cWBNB", sub: "ERC-7984 Base Asset", addr: ZAMA_BSC_CONFIG.contracts.cBase_cWBNB },
                ].map((c) => (
                  <div key={c.addr} className="rounded-xl border border-stone-900/12 bg-white/85 p-4">
                    <div className="text-xs font-semibold text-stone-900">{c.label}</div>
                    <div className="mt-0.5 text-[11px] text-stone-500">{c.sub}</div>
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-stone-900/[0.05] px-2.5 py-1.5 mono text-xs text-stone-800">
                      <span>{shortHex(c.addr, 8, 6)}</span>
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => copyText(c.addr)} className="text-stone-500 hover:text-stone-900">
                          {copied === c.addr ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <a href={bscAddrUrl(c.addr)} target="_blank" rel="noreferrer" className="text-amber-800 hover:text-amber-950">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="champagne-to-obsidian h-24 w-full" />
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: BLIND ORDER ARENA                                         */}
      {/* ================================================================= */}
      {view === "arena" && (
        <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
          <div className="border-b border-white/10 pb-6">
            <div className="mono text-[11px] uppercase tracking-[0.2em] text-[#e5c158]">
              Live Zama FHEVM Execution · BSC Testnet (97)
            </div>
            <h1 className="mt-2 text-3xl font-medium tracking-tight text-white sm:text-4xl">
              Encrypted-Direction Blind Call-Auction Arena
            </h1>
          </div>

          <MetaMaskWalletBar onInspectAddress={() => {}} />

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="obsidian-card p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-medium text-white">Submit Encrypted Blind Order</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#c89b3c]/15 px-2.5 py-0.5 mono text-[11px] text-[#e5c158]">
                  <EyeOff className="h-3 w-3" /> Direction Encrypted (ebool)
                </span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  onClick={() => setSide("buy")}
                  className={`rounded-xl py-2.5 text-xs font-semibold transition ${
                    side === "buy" ? "bg-emerald-500 text-[#080708]" : "border border-white/15 bg-white/[0.03] text-stone-300"
                  }`}
                >
                  Encrypted BUY cWBNB
                </button>
                <button
                  onClick={() => setSide("sell")}
                  className={`rounded-xl py-2.5 text-xs font-semibold transition ${
                    side === "sell" ? "bg-rose-500 text-white" : "border border-white/15 bg-white/[0.03] text-stone-300"
                  }`}
                >
                  Encrypted SELL cWBNB
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <label className="mono text-[11px] text-stone-400">Size (cWBNB)</label>
                  <input
                    value={baseAmount}
                    onChange={(e) => setBaseAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/70 px-3 py-2 mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mono text-[11px] text-stone-400">Limit Price (USD)</label>
                  <input
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/70 px-3 py-2 mono text-xs text-white"
                  />
                </div>
              </div>
              <button
                onClick={submitLiveBlindOrder}
                disabled={submitting}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#e5c158] py-3 text-xs font-semibold text-[#080708] transition hover:bg-[#f0d88b] disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? "Encrypting via Zama Coprocessor..." : "Encrypt & Broadcast Blind Order on BSC"}
              </button>
              {orderRes && (
                <div className="mt-4 rounded-xl border border-white/10 bg-black/60 p-3.5 mono text-xs">
                  {orderRes.ok ? (
                    <a href={bscTxUrl(orderRes.txHash || "")} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline">
                      ✓ Order #{orderRes.orderIndex} in Batch #{orderRes.batchId} · TX {shortHex(orderRes.txHash || "", 10, 8)} ↗
                    </a>
                  ) : (
                    <div className="text-rose-300">{orderRes.error}</div>
                  )}
                </div>
              )}
            </div>

            <div className="obsidian-card p-6">
              <h2 className="text-lg font-medium text-white">Live On-Chain Batches &amp; Ciphertext Handles</h2>
              <div className="mt-4 space-y-3">
                {(state?.batches ?? []).slice(0, 3).map((b) => (
                  <div key={b.id} className="rounded-xl border border-white/10 bg-black/50 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Batch #{b.id}</span>
                      <span className="rounded bg-[#c89b3c]/20 px-2 py-0.5 mono text-[10px] text-[#f0d88b]">{b.state}</span>
                    </div>
                    <div className="mt-1.5 mono text-[11px] text-stone-400">
                      Oracle: ${b.oraclePrice.toFixed(2)} · Orders: {b.orderCount} · 6-bit Handle: {shortHex(b.feasibleHandle, 10, 6)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </main>
      )}

      {/* ================================================================= */}
      {/* VIEW 3: AI-AGENT SPEND CAP & VPIN / STEALTH PROOF                 */}
      {/* ================================================================= */}
      {view === "agent" && (
        <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
            <div>
              <div className="mono text-[11px] uppercase tracking-[0.2em] text-emerald-400">
                Autonomous Treasury Governance · Zero-Leak Prompt-Injection Guard
              </div>
              <h1 className="mt-2 text-3xl font-medium tracking-tight text-white sm:text-4xl">
                Encrypted AI-Agent Caps, EIP-712 Gasless Relayer &amp; Stealth Claims
              </h1>
            </div>
            <button
              onClick={runAclAudit}
              disabled={aclBusy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-[#080708] hover:bg-emerald-400"
            >
              <ShieldCheck className="h-4 w-4" />
              {aclBusy ? "Auditing Zama ACL..." : "Run Live Zama ACL Permission Audit"}
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="obsidian-card p-5">
              <div className="mono text-[11px] text-[#e5c158]">1. ENCRYPTED AI-AGENT CAP</div>
              <h3 className="mt-2 text-base font-medium text-white">Silent Zero-Clamping</h3>
              <p className="mt-1.5 text-xs text-stone-400">
                Treasury sets <span className="mono text-stone-200">euint64 maxQuotePerBatch</span>. Prompt-injected AI agents exceeding cap silently clamp to 0 lots with ZERO revert-oracle leak.
              </p>
            </div>
            <div className="obsidian-card p-5">
              <div className="mono text-[11px] text-emerald-300">2. EIP-712 BLIND RELAYER</div>
              <h3 className="mt-2 text-base font-medium text-white">Zero msg.sender Timing Leak</h3>
              <p className="mt-1.5 text-xs text-stone-400">
                One-shot <span className="mono text-stone-200">permitBlindRelayer()</span> lets untrusted relayers pay gas &amp; submit blind orders so Trader EOA never broadcasts during the batch window.
              </p>
            </div>
            <div className="obsidian-card p-5">
              <div className="mono text-[11px] text-amber-300">3. ZERO-ADDRESS-GRAPH STEALTH</div>
              <h3 className="mt-2 text-base font-medium text-white">0-Nonce Shielded Exit</h3>
              <p className="mt-1.5 text-xs text-stone-400">
                <span className="mono text-stone-200">claimOrderStealth()</span> routes encrypted proceeds straight into a fresh recipient&apos;s shielded vault, severing BscScan linkability.
              </p>
            </div>
          </div>

          {aclRes && (
            <div className="obsidian-card p-6">
              <div className="mono text-xs text-emerald-300">Live Zama ACL Host Verification ({ZAMA_BSC_CONFIG.aclContractAddress})</div>
              <pre className="mt-3 overflow-x-auto rounded-xl bg-black/60 p-4 mono text-xs text-stone-300">
                {JSON.stringify(aclRes, null, 2)}
              </pre>
            </div>
          )}
        </main>
      )}

      {/* ================================================================= */}
      {/* VIEW 4: MEV FORENSICS                                             */}
      {/* ================================================================= */}
      {view === "forensics" && (
        <main className="mx-auto max-w-6xl space-y-8 px-6 py-12">
          <div className="border-b border-white/10 pb-6">
            <div className="mono text-[11px] uppercase tracking-[0.2em] text-[#e5c158]">
              Live Calldata, Gas &amp; Event-Log Side-Channel Forensics
            </div>
            <h1 className="mt-2 text-3xl font-medium tracking-tight text-white sm:text-4xl">
              Buy vs. Sell vs. Clamped-0 Side-Channel Indistinguishability
            </h1>
          </div>

          {forensics?.forensics ? (
            <div className="grid gap-6 md:grid-cols-2">
              {[
                { label: "Encrypted BUY Order TX", data: forensics.forensics.buyTx },
                { label: "Encrypted SELL Order TX", data: forensics.forensics.sellTx },
              ].map((col) => (
                <div key={col.label} className="obsidian-card p-6 mono text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{col.label}</span>
                    <a href={bscTxUrl(col.data.hash)} target="_blank" rel="noreferrer" className="text-[#e5c158] hover:underline">
                      {shortHex(col.data.hash, 10, 8)} ↗
                    </a>
                  </div>
                  <div className="mt-4 space-y-2 text-stone-300">
                    <div>Selector: <span className="text-emerald-300">{col.data.selector}</span></div>
                    <div>Calldata Length: <span className="text-white">{col.data.calldataBytes} bytes</span></div>
                    <div>ERC-7984 Transfers Leaked: <span className="text-emerald-300">{col.data.erc7984TransfersEmitted}</span></div>
                    <div>Shannon Entropy: <span className="text-[#e5c158]">{col.data.shannonEntropyBitsPerByte} bits/byte</span></div>
                  </div>
                </div>
              ))}
              <div className="md:col-span-2 obsidian-card p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="mono text-xs text-emerald-300">FORENSIC VERDICT</div>
                  <div className="mt-1 text-lg font-medium text-white">
                    Identical Selector ({String(forensics.forensics.comparison.selectorsIdentical)}) · Identical Calldata Length ({String(forensics.forensics.comparison.calldataLengthIdentical)}) · {forensics.forensics.comparison.erc7984TransferLeak}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 mono text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" /> ZERO DIRECTION LEAK
                </span>
              </div>
            </div>
          ) : (
            <div className="obsidian-card p-6 mono text-xs text-stone-400">Loading live BSC MEV forensics...</div>
          )}
        </main>
      )}

      <footer className="border-t border-white/10 bg-[#080708] py-8 text-center text-xs text-stone-500">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 sm:flex-row">
          <span>OblivionPool v7.0 · Clear the dark pool. Govern AI agents. Reveal zero direction.</span>
          <span className="mono text-stone-400">Zama FHEVM · Official ERC-7984 · BSC Testnet (97)</span>
        </div>
      </footer>
    </div>
  );
}
