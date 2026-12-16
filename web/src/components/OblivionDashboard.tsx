"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowDownUp,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import { ZAMA_BSC_CONFIG, bscAddrUrl, bscTxUrl, shortHex } from "@/lib/oblivion";

interface OrderItem {
  index: number;
  trader: string;
  isBuyHandle: string;
  effectiveBaseHandle: string;
  quoteAtMidHandle: string;
  feeQuoteHandle: string;
  claimed: boolean;
}

interface BatchItem {
  id: number;
  oraclePrice: number;
  oraclePriceRaw: string;
  openedAt: number;
  closesAt: number;
  settlementRequestedAt: number;
  orderCount: number;
  stateCode: number;
  state: string;
  feasibleHandle: string;
  analyticsHandles: {
    matchedBase: string;
    netBaseImbalance: string;
    totalFeeQuote: string;
  };
  orders: OrderItem[];
}

interface BscStatePayload {
  ok: boolean;
  chainId: number;
  blockNumber: number;
  fetchedAt: string;
  poolAddress: string;
  cQuoteAddress: string;
  cBaseAddress: string;
  lpTreasury: string;
  feeBps: number;
  currentBatchId: number;
  activePendingBatches: number;
  lpInventoryHandles: {
    quote: string;
    base: string;
  };
  batches: BatchItem[];
  error?: string;
}

interface BlindOrderResult {
  ok: boolean;
  txHash?: string;
  bscScanUrl?: string;
  blockNumber?: number;
  gasUsed?: string;
  batchId?: number;
  orderIndex?: number;
  relayerTrader?: string;
  encryptMs?: number;
  encryptedInputs?: {
    isBuyHandle: string;
    baseAmountHandle: string;
    limitPriceHandle: string;
    inputProofBytes: number;
  };
  plaintextSummary?: {
    direction: string;
    sizeWbnb: number;
    limitPriceUsd: number;
    oraclePriceUsd: number;
    limitCheckExpected: string;
  };
  error?: string;
}

interface VaultLookupResult {
  ok: boolean;
  address?: string;
  tBnbBalance?: string;
  vaultHandles?: { quote: string; base: string };
  walletTokenHandles?: { cUSDCMock: string; cWBNB: string };
  operatorsApproved?: { cUSDCMock: boolean; cWBNB: boolean };
  error?: string;
}

type TabKey = "arena" | "desk" | "compliance" | "audit";

const CONFIDENTIALITY_ROWS = [
  {
    field: "Order Direction (ebool isBuy)",
    status: "ENCRYPTED",
    decryptors: "Order owner + explicitly granted auditor (grantOrderAuditAccess)",
    why: "Prevents BscScan / MEV bots from even knowing whether a whale is buying or selling.",
  },
  {
    field: "Order Size & Limit Price (euint64)",
    status: "ENCRYPTED",
    decryptors: "Order owner + granted auditor (limit price is never stored after FHE check)",
    why: "Out-of-bounds, adverse-price, or underfunded orders silently clamp to 0 via FHE.select (zero revert oracle).",
  },
  {
    field: "Shielded Vault Balances (_vaultQuote / _vaultBase)",
    status: "ENCRYPTED",
    decryptors: "Vault owner + explicitly granted auditor (grantTraderAuditAccess)",
    why: "Pre-funded multi-asset vaults ensure submitBlindOrder emits ZERO ERC-7984 transfer events.",
  },
  {
    field: "Hidden LP Inventory (_lpInventoryQuote / _lpInventoryBase)",
    status: "ENCRYPTED",
    decryptors: "lpTreasury (auto-refreshed on every fill) + compliance auditor",
    why: "Eliminates LP inventory sniping & toxic order-flow hunting while earning 0.10% symmetric fees.",
  },
  {
    field: "Batch Totals, Matched CoW Volume & Net Imbalance",
    status: "ENCRYPTED",
    decryptors: "Pool contract internally; post-settlement analytics opt-in via grantBatchAnalyticsAccess",
    why: "Prevents cross-batch directional order-flow inference & keeps net imbalance side hidden.",
  },
  {
    field: "Batch Solvency Feasibility Bit (ebool feasible)",
    status: "1-BIT PUBLIC (KMS)",
    decryptors: "Publicly threshold-decrypted via Zama KMS & verified on-chain with FHE.checkSignatures",
    why: "Strict 1-bit minimal leakage: proves Hidden LP can cover residual net imbalance without revealing its size or side.",
  },
];

const AUDIT_FIXES = [
  {
    id: "#1",
    severity: "CRITICAL",
    title: "Overflow-Proof euint128 Bounds Check Before euint64 Cast",
    detail:
      "FHE.asEuint64(euint128) silently truncates mod 2^64. Hardened _computeBoundedQuote() enforces rawBase <= MAX_ORDER_BASE (1e12) and wideQuote <= MAX_ORDER_QUOTE (1e17) in euint128 BEFORE casting, silently clamping overflow attacks to 0.",
    test: "Test #2 PASS — Blocks 30.7B cWBNB wraparound theft attack silently to 0",
  },
  {
    id: "#2",
    severity: "CRITICAL",
    title: "Dedicated lpTreasury Role & Full Principal + Fee Withdrawal",
    detail:
      "Replaced trapped LP funds with explicit lpTreasury access control, auto-refreshing FHE.allow(_lpInventory*, lpTreasury) on every settlement so LP can decrypt & withdraw 100% of principal, swap proceeds, and totalFeeQuote.",
    test: "Test #1 PASS — LP withdraws principal + swap proceeds + 0.10% earned fees",
  },
  {
    id: "#7",
    severity: "CRITICAL",
    title: "Concurrent Pending-Batch LP Solvency Lock",
    detail:
      "Enforces activePendingBatches == 0 inside requestBatchSettlement() and openNextBatch() so two overlapping batches awaiting KMS decryption can never double-check or underflow Hidden LP Inventory.",
    test: "Test #6 PASS — Reverts with PendingBatchesExist until active KMS batch finalizes",
  },
  {
    id: "#3",
    severity: "HIGH",
    title: "Trustless KMS Liveness Escape Hatch (1-Hour Timeout)",
    detail:
      "Added emergencyRefundExpiredBatch(batchId) callable by anyone if Zama KMS fails to sign within KMS_TIMEOUT (3600s), guaranteeing trader collateral and LP withdrawals can never be permanently stuck.",
    test: "Test #4 PASS — Unlocks trapped collateral & LP withdrawals after 1 hour",
  },
  {
    id: "#4",
    severity: "HIGH",
    title: "Encrypted Limit Price Slippage Guard (Zero Direction Leak)",
    detail:
      "Every submitBlindOrder accepts encrypted externalEuint64 encLimitPrice. Homomorphically checks (limit >= oracle) for buys and (limit <= oracle) for sells without reverting or leaking direction.",
    test: "Test #3 PASS — Silently clamps adverse-price order to 0 with zero side-channel",
  },
  {
    id: "#8",
    severity: "HIGH",
    title: "Empty Expired Batch Rollover (Anti-Deadlock)",
    detail:
      "openNextBatch() gracefully closes an expired 0-order batch into Refunded before opening the next epoch, preventing permanent pool bricking if an auction window closes with zero orders.",
    test: "Test #7 PASS — Cleanly rolls over expired 0-order Batch #1 -> Batch #2",
  },
  {
    id: "#5",
    severity: "MEDIUM",
    title: "Zero-Wei-Drift Exact Quote Solvency Accounting",
    detail:
      "Accumulates exact per-order effQuoteMid into totalBuyQuoteMid & totalSellQuoteMid with independent buyDom and quoteBuyDom checks, preserving global conservation to 0 wei drift even at prime/odd prices ($333.333333).",
    test: "Test #5 PASS — 4-order odd-price batch preserves exact 0-wei sum conservation",
  },
  {
    id: "#6",
    severity: "MEDIUM",
    title: "Granular Per-Order Selective Compliance Receipt",
    detail:
      "Added grantOrderAuditAccess(batchId, orderIndex, auditor) alongside vault & batch analytics ACL grants, enabling institutional KYC/audit verification of a single trade without exposing the trader's full history.",
    test: "Test #1 PASS — Compliance auditor decrypts single trade receipt via Zama ACL",
  },
];

export default function OblivionDashboard() {
  const [tab, setTab] = useState<TabKey>("arena");
  const [state, setState] = useState<BscStatePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Blind Order Desk state
  const [isBuy, setIsBuy] = useState<boolean>(true);
  const [sizeWbnb, setSizeWbnb] = useState<string>("0.25");
  const [limitUsd, setLimitUsd] = useState<string>("620");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [orderRes, setOrderRes] = useState<BlindOrderResult | null>(null);

  // Vault Lookup state
  const [lookupAddr, setLookupAddr] = useState<string>("0xC98302d93a5F851bC31aFC75877432774B9938fF");
  const [lookupLoading, setLookupLoading] = useState<boolean>(false);
  const [lookupRes, setLookupRes] = useState<VaultLookupResult | null>(null);

  const fetchState = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const r = await fetch("/api/bsc/state", { cache: "no-store" });
      const data = (await r.json()) as BscStatePayload;
      setState(data);
    } catch (e) {
      setState({
        ok: false,
        chainId: 97,
        blockNumber: 0,
        fetchedAt: new Date().toISOString(),
        poolAddress: ZAMA_BSC_CONFIG.contracts.oblivionPool,
        cQuoteAddress: ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock,
        cBaseAddress: ZAMA_BSC_CONFIG.contracts.cBase_cWBNB,
        lpTreasury: "",
        feeBps: 10,
        currentBatchId: 0,
        activePendingBatches: 0,
        lpInventoryHandles: { quote: "0x0", base: "0x0" },
        batches: [],
        error: e instanceof Error ? e.message : "Failed to reach BSC Testnet RPC",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchState(false);
  }, [fetchState]);

  const handleSubmitBlindOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setOrderRes(null);
    try {
      const r = await fetch("/api/bsc/blind-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isBuy,
          baseAmountWbnb: Number(sizeWbnb),
          limitPriceUsd: Number(limitUsd),
        }),
      });
      const data = (await r.json()) as BlindOrderResult;
      setOrderRes(data);
      if (data.ok) {
        await fetchState(true);
      }
    } catch (err) {
      setOrderRes({
        ok: false,
        error: err instanceof Error ? err.message : "Order relay failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVaultLookup = async (addrOverride?: string) => {
    const target = (addrOverride ?? lookupAddr).trim();
    if (!target) return;
    setLookupLoading(true);
    setLookupRes(null);
    try {
      const r = await fetch(`/api/bsc/vault-lookup?address=${encodeURIComponent(target)}`);
      const data = (await r.json()) as VaultLookupResult;
      setLookupRes(data);
    } catch (err) {
      setLookupRes({
        ok: false,
        error: err instanceof Error ? err.message : "Lookup failed",
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const latestBatch = state?.batches?.[0];
  const settledBatch = state?.batches?.find((b) => b.state === "Settled") || state?.batches?.[state.batches.length - 1];

  return (
    <div className="min-h-screen pb-16">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07080c]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/30 bg-gradient-to-br from-amber-500/20 to-cyan-500/15 shadow-lg shadow-amber-500/10">
              <Shield className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">OblivionPool</h1>
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  v2.0 FHEVM
                </span>
                <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  BSC Testnet · 97
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Encrypted-Direction Multi-Party CoW Dark Pool & Hidden LP Engine · Zama Protocol + ERC-7984
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={bscAddrUrl(ZAMA_BSC_CONFIG.contracts.oblivionPool)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 font-mono text-slate-200 transition hover:border-amber-400/50 hover:text-amber-300"
            >
              Pool: {shortHex(ZAMA_BSC_CONFIG.contracts.oblivionPool, 6, 4)}
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
            <a
              href={bscAddrUrl(ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/30 px-2.5 py-1.5 font-mono text-cyan-200 transition hover:border-cyan-400"
            >
              Zama cUSDCMock
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
            <button
              onClick={() => fetchState(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-slate-200 transition hover:border-amber-400/50 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              {state?.blockNumber ? `#${state.blockNumber.toLocaleString()}` : "Sync"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Hero KPI Banner */}
        <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-[#0e1118] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Live Pool Batch</span>
              <Layers className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {loading ? "…" : `Batch #${state?.currentBatchId ?? 0}`}
              </span>
              {latestBatch && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    latestBatch.state === "Open"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : latestBatch.state === "Settled"
                        ? "bg-cyan-500/15 text-cyan-300"
                        : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {latestBatch.state}
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Oracle: ${latestBatch ? latestBatch.oraclePrice.toFixed(2) : "600.00"} / cWBNB
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0e1118] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Direction Leakage</span>
              <EyeOff className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-cyan-300">0 Bits</div>
            <div className="mt-1 text-[11px] text-slate-500">ebool isBuy + Shielded Vaults</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0e1118] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>KMS Leakage Floor</span>
              <KeyRound className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-amber-300">1 Bit</div>
            <div className="mt-1 text-[11px] text-slate-500">Only feasible(true/false) decrypted</div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0e1118] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>LP Fee / Cap</span>
              <Activity className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-emerald-300">
              {((state?.feeBps ?? 10) / 100).toFixed(2)}%
            </div>
            <div className="mt-1 text-[11px] text-slate-500">O(1) FHE ops/order · 32 max/batch</div>
          </div>

          <div className="col-span-2 rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-4 lg:col-span-1">
            <div className="flex items-center justify-between text-xs text-emerald-300">
              <span>Security Audit</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1.5 text-2xl font-bold text-white">8 Fixes</div>
            <div className="mt-1 text-[11px] text-emerald-300/80">7/7 Adversarial Tests PASS</div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <nav className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {[
            { id: "arena" as TabKey, label: "MEV Sniper vs FHE Arena", icon: EyeOff },
            { id: "desk" as TabKey, label: "Live Blind Order Desk (BSC Testnet)", icon: Zap },
            { id: "compliance" as TabKey, label: "Hidden LP & Selective Compliance", icon: Lock },
            { id: "audit" as TabKey, label: "Confidentiality Matrix & 8-Fix Audit", icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
                  active
                    ? "border border-amber-400/40 bg-amber-400/15 text-amber-200 shadow-sm shadow-amber-500/10"
                    : "border border-slate-800 bg-[#0e1118] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: MEV SNIPER VS FHE ARENA */}
        {tab === "arena" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-amber-500/25 bg-gradient-to-r from-amber-500/10 via-[#0e1118] to-cyan-500/10 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-3xl">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                    <Sparkles className="h-3 w-3" /> Why FHE Is Strictly Necessary (Mathematically Impossible With ZK Alone)
                  </div>
                  <h2 className="mt-2 text-xl font-bold text-white">
                    Multi-Party CoW Netting Over Shared Encrypted State — Even Buy vs Sell Is Invisible
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                    Pure ZK-SNARKs can only prove facts about a single prover&apos;s private witness — they cannot sum
                    mutually distrusting traders&apos; hidden Buy/Sell orders and net them against a Hidden LP Reserve without a
                    trusted sequencer. OblivionPool runs homomorphic CoW netting directly on BSC Testnet via Zama Protocol
                    (FHEVM) + OpenZeppelin <code className="text-cyan-300">ERC-7984</code>, revealing ONLY{" "}
                    <strong className="text-amber-300">1 single bit</strong> (<code className="text-amber-200">batchFeasible</code>)
                    via Zama KMS <code className="text-cyan-300">FHE.checkSignatures</code>.
                  </p>
                </div>
                <button
                  onClick={() => setTab("desk")}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
                >
                  <Zap className="h-4 w-4" /> Try Live Blind Order
                </button>
              </div>
            </div>

            {/* Split Comparison: MEV Bot vs FHE Coprocessor */}
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Left: MEV Bot */}
              <div className="rounded-2xl border border-rose-500/30 bg-[#0e1118] p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-5 w-5 text-rose-400" />
                    <h3 className="text-base font-bold text-white">What an MEV Sniper / BscScan Observer Sees</h3>
                  </div>
                  <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                    0% Actionable Signal
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  Live on-chain ciphertext handles fetched right now from BSC Testnet Contract{" "}
                  <code className="text-slate-200">{shortHex(ZAMA_BSC_CONFIG.contracts.oblivionPool)}</code>:
                </p>

                <div className="mt-4 space-y-2.5 rounded-xl border border-slate-800 bg-[#07080c] p-3.5 font-mono text-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                    <span className="text-slate-400">Hidden LP cUSDC Handle</span>
                    <span className="text-rose-300">{shortHex(state?.lpInventoryHandles?.quote || "0x…", 12, 8)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                    <span className="text-slate-400">Hidden LP cWBNB Handle</span>
                    <span className="text-rose-300">{shortHex(state?.lpInventoryHandles?.base || "0x…", 12, 8)}</span>
                  </div>
                  {settledBatch?.orders?.[0] ? (
                    <>
                      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                        <span className="text-slate-400">Order #0 ebool isBuy</span>
                        <span className="text-amber-300">{shortHex(settledBatch.orders[0].isBuyHandle, 12, 8)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                        <span className="text-slate-400">Order #0 euint64 size</span>
                        <span className="text-amber-300">{shortHex(settledBatch.orders[0].effectiveBaseHandle, 12, 8)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-500">Syncing live batch order handles from BSC Testnet…</div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-slate-400">ERC-7984 Transfers on Submit</span>
                    <span className="font-semibold text-emerald-400">ZERO (Shielded Vault Pre-Funding)</span>
                  </div>
                </div>

                <ul className="mt-4 space-y-1.5 text-xs text-slate-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Cannot tell if Whale A is <strong className="text-white">Buying or Selling</strong> (`ebool isBuy` encrypted)
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Cannot sandwich or front-run order size or limit price (silently clamped on failure)
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Cannot snipe LP depth or infer batch net imbalance direction
                  </li>
                </ul>
              </div>

              {/* Right: FHE Homomorphic Engine */}
              <div className="rounded-2xl border border-cyan-500/30 bg-[#0e1118] p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Lock className="h-5 w-5 text-cyan-400" />
                    <h3 className="text-base font-bold text-white">What OblivionPool Computes Homomorphically</h3>
                  </div>
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
                    O(1) FHE Ops / Order
                  </span>
                </div>

                <div className="mt-4 space-y-3 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-[#07080c] p-3.5">
                    <div className="font-semibold text-amber-300">Step 1 · Blind Order Submission (Encrypted 3-Tuple)</div>
                    <p className="mt-1 text-slate-300">
                      Each trader submits <code className="text-cyan-300">(ebool isBuy, euint64 size, euint64 limitPrice)</code>.
                      Contract runs overflow check in <code className="text-cyan-300">euint128</code>, limit-price guard, and
                      vault balance check homomorphically, updating <code className="text-cyan-300">totalBuyBase</code> &amp;{" "}
                      <code className="text-cyan-300">totalSellBase</code> via <code className="text-cyan-300">FHE.select</code>.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#07080c] p-3.5">
                    <div className="font-semibold text-cyan-300">Step 2 · Multi-Party CoW Netting vs Hidden LP</div>
                    <p className="mt-1 text-slate-300">
                      <code className="text-emerald-300">matched = FHE.min(totalBuy, totalSell)</code> matches opposing whales
                      peer-to-peer at mid-price (e.g. 10 Buy vs 9 Sell → <strong>90% P2P CoW</strong>!). Hidden LP only checks
                      solvency against residual <code className="text-emerald-300">|totalBuy - totalSell|</code>.
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3.5">
                    <div className="font-semibold text-emerald-300">Step 3 · 1-Bit Zama KMS Threshold Decryption</div>
                    <p className="mt-1 text-slate-300">
                      Calls <code className="text-amber-300">FHE.makePubliclyDecryptable(batchFeasible)</code>. Zama KMS signs
                      ONLY 1 boolean bit (456-byte threshold proof on Batch #1); <code className="text-amber-300">finalizeBatchSettlement()</code> verifies the
                      cryptographic proof on-chain via <code className="text-amber-300">FHE.checkSignatures</code>!
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Verified Batch #1 Live BSC Testnet TX Proof Trail */}
            <div className="rounded-2xl border border-emerald-500/25 bg-[#0e1118] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-emerald-300">
                    Verified Batch #1 Live BSC Testnet + Zama KMS Proof Trail (90% CoW Matched · 456-Byte KMS Proof)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Every step executed live on BSC Testnet (Chain ID 97) with Zama&apos;s official cUSDCMock — click any TX to inspect opaque calldata on BscScan:
                  </p>
                </div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "1. Official cUSDCMock Wrap", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.wrapCusdcA },
                  { label: "2. Hidden LP Reserve Seed", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.lpAddQuote },
                  { label: "3. Trader A Blind Order (BUY)", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.submitBlindOrderA },
                  { label: "4. Trader B Blind Order (SELL)", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.submitBlindOrderB },
                  { label: "5. CoW Netting + 1-Bit KMS Req", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.requestBatchSettlement },
                  { label: "6. KMS checkSignatures Finalize", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.finalizeBatchSettlement },
                  { label: "7. Trader A Claim Settlement", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.claimOrderA },
                  { label: "8. Trader B Claim Settlement", tx: ZAMA_BSC_CONFIG.verifiedBatch1Proof.claimOrderB },
                ].map((item) => (
                  <a
                    key={item.label}
                    href={bscTxUrl(item.tx)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#07080c] px-3 py-2.5 text-xs transition hover:border-emerald-400/50 hover:text-emerald-200"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-200">{item.label}</div>
                      <div className="font-mono text-[11px] text-slate-500">{shortHex(item.tx, 8, 6)}</div>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  </a>
                ))}
              </div>
            </div>

            {/* Live On-Chain BSC Testnet Batches Table */}
            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-white">Live On-Chain Batches (BSC Testnet Chain ID 97)</h3>
                  <p className="text-xs text-slate-400">
                    Directly queried via JSON-RPC from{" "}
                    <a
                      href={bscAddrUrl(ZAMA_BSC_CONFIG.contracts.oblivionPool)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-amber-300 hover:underline"
                    >
                      {ZAMA_BSC_CONFIG.contracts.oblivionPool}
                    </a>
                  </p>
                </div>
                <div className="flex gap-2 text-xs">
                  <a
                    href={bscTxUrl(ZAMA_BSC_CONFIG.deployTxs.oblivionPool)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-300 hover:border-amber-400/50 hover:text-amber-300"
                  >
                    Pool Deploy TX <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={bscTxUrl(ZAMA_BSC_CONFIG.deployTxs.cWBNB)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300"
                  >
                    cWBNB Deploy TX <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {loading ? (
                <div className="py-10 text-center text-sm text-slate-400">Loading live BSC Testnet batches…</div>
              ) : !state?.batches?.length ? (
                <div className="py-10 text-center text-sm text-rose-300">
                  {state?.error || "No batches found yet."}
                </div>
              ) : (
                <div className="space-y-4">
                  {state.batches.map((b) => (
                    <div key={b.id} className="rounded-xl border border-slate-800 bg-[#07080c] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-sm font-bold text-white">Batch #{b.id}</span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              b.state === "Settled"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : b.state === "Open"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : b.state === "PendingDecryption"
                                    ? "bg-cyan-500/15 text-cyan-300"
                                    : "bg-slate-700 text-slate-300"
                            }`}
                          >
                            {b.state}
                          </span>
                          <span className="text-xs text-slate-400">
                            Oracle: <strong className="text-slate-200">${b.oraclePrice.toFixed(2)}</strong>
                          </span>
                          <span className="text-xs text-slate-400">
                            Blind Orders: <strong className="text-white">{b.orderCount}</strong>
                          </span>
                        </div>
                        {b.feasibleHandle && !/^0x0+$/.test(b.feasibleHandle) && (
                          <div className="font-mono text-[11px] text-cyan-300">
                            1-Bit KMS Handle: {shortHex(b.feasibleHandle, 10, 6)}
                          </div>
                        )}
                      </div>

                      {b.orders.length > 0 && (
                        <div className="mt-3 overflow-x-auto">
                          <table className="w-full text-left font-mono text-xs">
                            <thead>
                              <tr className="border-b border-slate-800 text-[11px] text-slate-500">
                                <th className="py-1.5 pr-3">#</th>
                                <th className="py-1.5 pr-3">Trader</th>
                                <th className="py-1.5 pr-3">isBuy (ebool)</th>
                                <th className="py-1.5 pr-3">Size (euint64)</th>
                                <th className="py-1.5 pr-3">QuoteMid (euint64)</th>
                                <th className="py-1.5">Claimed</th>
                              </tr>
                            </thead>
                            <tbody>
                              {b.orders.map((o) => (
                                <tr key={o.index} className="border-b border-slate-900/80 text-slate-300">
                                  <td className="py-2 pr-3 text-slate-500">{o.index}</td>
                                  <td className="py-2 pr-3">
                                    <a
                                      href={bscAddrUrl(o.trader)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-amber-300 hover:underline"
                                    >
                                      {shortHex(o.trader, 6, 4)}
                                    </a>
                                  </td>
                                  <td className="py-2 pr-3 text-rose-300">{shortHex(o.isBuyHandle, 10, 6)}</td>
                                  <td className="py-2 pr-3 text-cyan-300">{shortHex(o.effectiveBaseHandle, 10, 6)}</td>
                                  <td className="py-2 pr-3 text-slate-400">{shortHex(o.quoteAtMidHandle, 10, 6)}</td>
                                  <td className="py-2">
                                    {o.claimed ? (
                                      <span className="text-emerald-400">Yes</span>
                                    ) : (
                                      <span className="text-slate-500">Pending</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: LIVE BLIND ORDER DESK */}
        {tab === "desk" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-amber-500/30 bg-[#0e1118] p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                    Zero-Wallet Gasless Judge Mode · Real BSC Testnet TX
                  </span>
                  <h2 className="mt-2 text-lg font-bold text-white">Submit Live Encrypted-Direction Blind Order</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Encrypts <code className="text-cyan-300">(ebool isBuy, euint64 size, euint64 limitPrice)</code> live via{" "}
                    <code className="text-amber-300">https://relayer.testnet.zama.org</code> and broadcasts a real
                    transaction to OblivionPool on BSC Testnet (Chain ID 97).
                  </p>
                </div>
                <ArrowDownUp className="h-6 w-6 text-amber-400" />
              </div>

              <form onSubmit={handleSubmitBlindOrder} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Order Direction (Encrypted as <code className="text-amber-300">ebool isBuy</code> — Invisible On-Chain!)
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setIsBuy(true);
                        if (Number(limitUsd) < 600) setLimitUsd("620");
                      }}
                      className={`rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                        isBuy
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : "border-slate-800 bg-[#07080c] text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      BUY cWBNB (with cUSDC)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsBuy(false);
                        if (Number(limitUsd) > 600) setLimitUsd("580");
                      }}
                      className={`rounded-xl border px-4 py-3 text-sm font-semibold transition ${
                        !isBuy
                          ? "border-rose-400 bg-rose-500/20 text-rose-200"
                          : "border-slate-800 bg-[#07080c] text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      SELL cWBNB (for cUSDC)
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Order Size (cWBNB · 0.05 – 1.50)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      max="1.5"
                      value={sizeWbnb}
                      onChange={(e) => setSizeWbnb(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-[#07080c] px-3.5 py-2.5 font-mono text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Encrypted Limit Price (USD · Oracle = ${latestBatch?.oraclePrice?.toFixed(0) || "600"})
                    </label>
                    <input
                      type="number"
                      step="10"
                      min="100"
                      max="2000"
                      value={limitUsd}
                      onChange={(e) => setLimitUsd(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-[#07080c] px-3.5 py-2.5 font-mono text-sm text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#07080c] p-3 text-xs text-slate-400">
                  <strong className="text-amber-300">Pro Tip (Test Audit Fix #4):</strong> Try setting a{" "}
                  <strong>BUY</strong> order with limit <code className="text-white">$550</code> (below the $600 oracle).
                  Notice the TX still succeeds with <strong>ZERO revert</strong> — the FHE coprocessor silently clamps your
                  effective size to 0 so observers cannot infer whether your order was a Buy or Sell!
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-300 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/15 transition hover:brightness-110 disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Encrypting TFHE Inputs via Zama Relayer &amp; Broadcasting to BSC Testnet…
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      Encrypt &amp; Submit Live Blind Order on BSC Testnet
                    </>
                  )}
                </button>
              </form>

              {orderRes && (
                <div
                  className={`mt-5 rounded-xl border p-4 text-xs ${
                    orderRes.ok
                      ? "border-emerald-500/40 bg-emerald-950/20 text-emerald-100"
                      : "border-rose-500/40 bg-rose-950/20 text-rose-200"
                  }`}
                >
                  {orderRes.ok ? (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-sm font-bold text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" /> Live Blind Order Confirmed on BSC Testnet!
                        </span>
                        {orderRes.bscScanUrl && (
                          <a
                            href={orderRes.bscScanUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/30"
                          >
                            Verify on BscScan <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <div className="grid gap-1.5 rounded-lg bg-[#07080c]/80 p-3 font-mono text-[11px]">
                        <div>
                          <span className="text-slate-400">TX Hash: </span>
                          <span className="text-amber-300">{orderRes.txHash}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Batch / Order: </span>
                          <span className="text-white">
                            Batch #{orderRes.batchId} · Order #{orderRes.orderIndex} (Block #{orderRes.blockNumber} · Gas{" "}
                            {orderRes.gasUsed})
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Zama TFHE Encrypt Time: </span>
                          <span className="text-cyan-300">
                            {orderRes.encryptMs} ms · ZKPoK InputProof: {orderRes.encryptedInputs?.inputProofBytes} bytes
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">encIsBuy Handle: </span>
                          <span className="text-rose-300">{orderRes.encryptedInputs?.isBuyHandle}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Limit Guard Outcome: </span>
                          <span className="text-emerald-300">{orderRes.plaintextSummary?.limitCheckExpected}</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <strong>Error:</strong> {orderRes.error}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right: Live Shielded Vault & ERC-7984 Handle Inspector */}
            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-6 lg:col-span-5">
              <div className="flex items-center gap-2">
                <Search className="h-5 w-5 text-cyan-400" />
                <h3 className="text-base font-bold text-white">Live Shielded Vault &amp; ERC-7984 Inspector</h3>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Query any BSC Testnet address to verify its live <code className="text-cyan-300">cUSDCMock</code>,{" "}
                <code className="text-cyan-300">cWBNB</code>, and OblivionPool shielded vault ciphertext handles directly
                from chain state.
              </p>

              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  value={lookupAddr}
                  onChange={(e) => setLookupAddr(e.target.value)}
                  placeholder="0x..."
                  className="flex-1 rounded-xl border border-slate-700 bg-[#07080c] px-3 py-2 font-mono text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
                <button
                  onClick={() => handleVaultLookup()}
                  disabled={lookupLoading}
                  className="rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {lookupLoading ? "…" : "Inspect"}
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
                <button
                  onClick={() => {
                    const a = "0xC98302d93a5F851bC31aFC75877432774B9938fF";
                    setLookupAddr(a);
                    handleVaultLookup(a);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:border-amber-400/50 hover:text-amber-300"
                >
                  Trader A / LP Treasury
                </button>
                <button
                  onClick={() => {
                    const a = "0x86FFf29Df16021fAc43517F46FE8340efEF0FF55";
                    setLookupAddr(a);
                    handleVaultLookup(a);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300"
                >
                  Trader B (Counterparty)
                </button>
              </div>

              {lookupRes && (
                <div className="mt-4 rounded-xl border border-slate-800 bg-[#07080c] p-3.5 font-mono text-xs">
                  {lookupRes.ok ? (
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Gas Balance</span>
                        <span className="text-white">{Number(lookupRes.tBnbBalance).toFixed(4)} tBNB</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">ERC-7984 Operators</span>
                        <span className="text-emerald-400">
                          cUSDC: {lookupRes.operatorsApproved?.cUSDCMock ? "Approved" : "No"} · cWBNB:{" "}
                          {lookupRes.operatorsApproved?.cWBNB ? "Approved" : "No"}
                        </span>
                      </div>
                      <div className="border-t border-slate-800 pt-2">
                        <div className="text-[11px] text-slate-500">OblivionPool Shielded Vault cUSDC Handle</div>
                        <div className="break-all text-amber-300">{lookupRes.vaultHandles?.quote}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">OblivionPool Shielded Vault cWBNB Handle</div>
                        <div className="break-all text-cyan-300">{lookupRes.vaultHandles?.base}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Wallet Official Zama cUSDCMock Handle</div>
                        <div className="break-all text-slate-300">{lookupRes.walletTokenHandles?.cUSDCMock}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-rose-300">{lookupRes.error}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: HIDDEN LP & SELECTIVE COMPLIANCE */}
        {tab === "compliance" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-6">
              <div className="flex items-center gap-2">
                <EyeOff className="h-5 w-5 text-amber-400" />
                <h2 className="text-lg font-bold text-white">Hidden LP Inventory Engine (Audit Fix #2)</h2>
              </div>
              <p className="mt-2 text-sm text-slate-300">
                On transparent AMMs (PancakeSwap / Uniswap), market makers suffer severe adverse selection (LVR) because
                exact liquidity ticks and inventory limits are public. In OblivionPool:
              </p>
              <ul className="mt-3 space-y-2 text-xs text-slate-300">
                <li className="rounded-lg border border-slate-800 bg-[#07080c] p-3">
                  <strong className="text-amber-300">1. Peer-to-Peer First (CoW):</strong> Opposing encrypted orders match
                  first via <code className="text-cyan-300">FHE.min(totalBuy, totalSell)</code>. The LP never touches
                  matched flow yet earns symmetric <code className="text-emerald-300">0.10%</code> protocol fees on every
                  settled trade!
                </li>
                <li className="rounded-lg border border-slate-800 bg-[#07080c] p-3">
                  <strong className="text-cyan-300">2. Hidden Residual Backstop:</strong> Only residual{" "}
                  <code className="text-cyan-300">|totalBuy - totalSell|</code> hits <code className="text-white">_lpInventoryQuote</code>{" "}
                  / <code className="text-white">_lpInventoryBase</code>. Both handles stay permanently encrypted.
                </li>
                <li className="rounded-lg border border-slate-800 bg-[#07080c] p-3">
                  <strong className="text-emerald-300">3. Auto-Refreshed LP ACL:</strong> On every batch settlement,{" "}
                  <code className="text-white">FHE.allow(_lpInventory*, lpTreasury)</code> grants the LP Treasury instant
                  user-decryption rights &amp; 100% withdrawal capability for principal + swap proceeds + accrued fees.
                </li>
              </ul>

              <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-950/10 p-4 font-mono text-xs">
                <div className="text-amber-300">Live BSC Testnet LP Treasury</div>
                <div className="mt-1 break-all text-white">{state?.lpTreasury || ZAMA_BSC_CONFIG.contracts.oblivionPool}</div>
                <div className="mt-2 text-slate-400">Encrypted Quote Handle: {shortHex(state?.lpInventoryHandles?.quote || "0x", 14, 8)}</div>
                <div className="text-slate-400">Encrypted Base Handle: {shortHex(state?.lpInventoryHandles?.base || "0x", 14, 8)}</div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-6">
              <div className="flex items-center gap-2">
                <Eye className="h-5 w-5 text-cyan-400" />
                <h2 className="text-lg font-bold text-white">Institutional Selective Compliance (Zama ACL)</h2>
              </div>
              <p className="mt-2 text-sm text-slate-300">
                Real-world DeFi privacy requires regulator-compatible selective disclosure — NOT an opaque mixer.
                OblivionPool implements 4 granular Zama ACL hooks directly on-chain:
              </p>

              <div className="mt-4 space-y-3 text-xs">
                {[
                  {
                    fn: "grantOrderAuditAccess(batchId, orderIndex, auditor)",
                    scope: "Single-Trade Receipt (Audit Fix #6)",
                    desc: "Trader discloses one specific order's encrypted direction, base size, mid quote, and fee to an auditor without revealing any other trades.",
                  },
                  {
                    fn: "grantTraderAuditAccess(auditor)",
                    scope: "Trader Shielded Vault",
                    desc: "Trader grants view-only Zama ACL decryption of their current cUSDC & cWBNB shielded vault balances.",
                  },
                  {
                    fn: "grantBatchAnalyticsAccess(batchId, auditor)",
                    scope: "Post-Settlement Batch Telemetry",
                    desc: "Pool governance grants auditor read access to encrypted matchedBase, netBaseImbalance, and totalFeeQuote after settlement.",
                  },
                  {
                    fn: "grantLpInventoryAuditAccess(auditor)",
                    scope: "LP Solvency Proof",
                    desc: "Proves institutional LP capital adequacy & fee accrual to an external auditor without leaking depth to public MEV bots.",
                  },
                ].map((item) => (
                  <div key={item.fn} className="rounded-xl border border-slate-800 bg-[#07080c] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="font-semibold text-cyan-300">{item.fn}</code>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">{item.scope}</span>
                    </div>
                    <p className="mt-1.5 text-slate-400">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CONFIDENTIALITY MATRIX & 8-FIX AUDIT */}
        {tab === "audit" && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-6">
              <div className="flex items-center gap-2">
                <Terminal className="h-5 w-5 text-amber-400" />
                <h2 className="text-lg font-bold text-white">
                  Confidentiality Threat Model — What Stays Encrypted &amp; Who Can Decrypt It
                </h2>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2.5 pr-4">State Variable / Signal</th>
                      <th className="py-2.5 pr-4">On-Chain Status</th>
                      <th className="py-2.5 pr-4">Authorized Decryptors (Zama ACL / KMS)</th>
                      <th className="py-2.5">Security Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {CONFIDENTIALITY_ROWS.map((row) => (
                      <tr key={row.field}>
                        <td className="py-3 pr-4 font-mono font-semibold text-white">{row.field}</td>
                        <td className="py-3 pr-4">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              row.status === "ENCRYPTED"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-slate-300">{row.decryptors}</td>
                        <td className="py-3 text-slate-400">{row.why}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0e1118] p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-400" />
                  <h2 className="text-lg font-bold text-white">
                    Pre-Deployment Security Audit Log (8 Fixes Verified by 7/7 Adversarial Hardhat Tests)
                  </h2>
                </div>
                <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                  Solidity 0.8.27 · viaIR · cancun · 0 Warnings
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {AUDIT_FIXES.map((fix) => (
                  <div key={fix.id} className="rounded-xl border border-slate-800 bg-[#07080c] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-white">Audit Fix {fix.id}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          fix.severity === "CRITICAL"
                            ? "bg-rose-500/20 text-rose-300"
                            : fix.severity === "HIGH"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-cyan-500/20 text-cyan-300"
                        }`}
                      >
                        {fix.severity}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-slate-100">{fix.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{fix.detail}</p>
                    <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {fix.test}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
