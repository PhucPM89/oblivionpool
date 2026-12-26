import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG, bscTxUrl } from "@/lib/oblivion";
import { getBscFheInstance } from "@/lib/fheServer";
import { createBscProvider, isAllowedPostOrigin, sanitizeRpcError } from "@/lib/bscProvider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CHAINLINK_BNB_USD_BSC_TESTNET = "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526";
const CHAINLINK_ABI = [
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function decimals() view returns (uint8)",
];

let lastSettleMs = 0;

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function POST(req: NextRequest) {
  let provider: ethers.JsonRpcProvider | null = null;
  try {
    if (!isAllowedPostOrigin(req)) {
      return NextResponse.json({ ok: false, error: "Forbidden cross-origin request." }, { status: 403 });
    }
    const rawKey = (process.env.RELAYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || "").trim();
    if (!rawKey) {
      return NextResponse.json({ ok: false, error: "Relayer key not configured." }, { status: 503 });
    }
    const now = Date.now();
    if (now - lastSettleMs < 25_000) {
      const waitSec = Math.ceil((25_000 - (now - lastSettleMs)) / 1000);
      return NextResponse.json(
        { ok: false, error: `Cooldown active — wait ${waitSec}s before running another live KMS settlement.` },
        { status: 429 }
      );
    }
    lastSettleMs = now;

    provider = createBscProvider();
    const ownerWallet = new ethers.Wallet(rawKey, provider);
    // Red-Team v3.0 Fix [CRITICAL-3]: NEVER derive Trader B key deterministically from public address!
    const traderBKey = (process.env.TRADER_B_PRIVATE_KEY || "").trim();
    const traderB = traderBKey ? new ethers.Wallet(traderBKey, provider) : null;

    const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
    const poolOwner = new ethers.Contract(poolAddr, POOL_ABI, ownerWallet);
    const poolB = traderB ? new ethers.Contract(poolAddr, POOL_ABI, traderB) : null;

    let batchId = Number(await poolOwner.currentBatchId());
    let meta = await poolOwner.getBatchMeta(batchId);
    const nowSec = Math.floor(Date.now() / 1000);
    const steps: Array<{ step: string; txHash?: string; url?: string; detail: string }> = [];

    // Helper: compute live Chainlink BNB/USD price strictly clamped to [lpMinOraclePrice, lpMaxOraclePrice]
    const getSafeNextOraclePrice = async (fallbackRaw: bigint): Promise<{ raw: bigint; usd: number }> => {
      let raw = fallbackRaw;
      try {
        const cl = new ethers.Contract(CHAINLINK_BNB_USD_BSC_TESTNET, CHAINLINK_ABI, provider);
        const [rd, dec] = await Promise.all([cl.latestRoundData(), cl.decimals()]);
        const usd = Number(rd[1]) / 10 ** Number(dec);
        if (usd > 50 && usd < 5000) {
          raw = BigInt(Math.round(usd * 1_000_000));
        }
      } catch {}
      try {
        const [minC, maxC] = await Promise.all([poolOwner.lpMinOraclePrice(), poolOwner.lpMaxOraclePrice()]);
        const minB = BigInt(minC);
        const maxB = BigInt(maxC);
        if (raw < minB) raw = minB;
        if (raw > maxB) raw = maxB;
      } catch {}
      return { raw, usd: Number((Number(raw) / 1e6).toFixed(2)) };
    };

    const openNextSmart = async (fallbackRaw: bigint) => {
      const boundFeed = String(await poolOwner.priceFeed());
      const passPrice = boundFeed && boundFeed !== ethers.ZeroAddress ? 0n : (await getSafeNextOraclePrice(fallbackRaw)).raw;
      const txNext = await poolOwner.openNextBatch(passPrice, BigInt(7 * 86400));
      await txNext.wait();
      const nid = Number(await poolOwner.currentBatchId());
      const nMeta = await poolOwner.getBatchMeta(nid);
      return {
        txHash: txNext.hash,
        batchId: nid,
        meta: nMeta,
        oracleUsd: Number((Number(nMeta.oraclePrice) / 1e6).toFixed(2)),
      };
    };

    // Round-3 HIGH-3 + Round-6 MED-2 FIX: Complete 3-branch Auto-Recovery passing `0n` when Chainlink is bound
    // so openNextBatch derives exact on-chain Chainlink spot price with 0% stale-fallback revert risk!
    if (Number(meta.state) === 3 || Number(meta.state) === 4) {
      const opened = await openNextSmart(BigInt(meta.oraclePrice));
      steps.push({
        step: `0. Recovered Finalized Batch #${batchId} -> Opened Batch #${opened.batchId}`,
        txHash: opened.txHash,
        url: bscTxUrl(opened.txHash),
        detail: `On-chain Chainlink BNB/USD spot = $${opened.oracleUsd.toFixed(2)}`,
      });
      batchId = opened.batchId;
      meta = opened.meta;
    } else if (Number(meta.state) === 2 && nowSec > Number(meta.settlementRequestedAt) + 3600) {
      const txRef = await poolOwner.emergencyRefundExpiredBatch(batchId);
      await txRef.wait();
      steps.push({
        step: `0. KMS Timeout Emergency Refund (Batch #${batchId})`,
        txHash: txRef.hash,
        url: bscTxUrl(txRef.hash),
        detail: "Recovered timed-out PendingDecryption batch cleanly",
      });
      const opened = await openNextSmart(BigInt(meta.oraclePrice));
      batchId = opened.batchId;
      meta = opened.meta;
    } else if (Number(meta.state) === 1 && Number(meta.orderCount) === 0 && nowSec > Number(meta.closesAt)) {
      const opened = await openNextSmart(BigInt(meta.oraclePrice));
      steps.push({
        step: `0. Rolled Expired Empty Batch #${batchId}`,
        txHash: opened.txHash,
        url: bscTxUrl(opened.txHash),
        detail: `Opened fresh Batch #${opened.batchId} at on-chain Chainlink $${opened.oracleUsd.toFixed(2)}`,
      });
      batchId = opened.batchId;
      meta = opened.meta;
    }

    const oraclePriceRaw = BigInt(meta.oraclePrice);
    const fhe = await getBscFheInstance();

    if (Number(meta.state) === 1) {
      // Ensure at least 2 multi-party orders exist in this batch so CoW netting occurs!
      if (Number(meta.orderCount) === 0) {
        const encA = await fhe
          .createEncryptedInput(poolAddr, ownerWallet.address)
          .addBool(true)
          .add64(250_000n) // 0.25 cWBNB BUY
          .add64(oraclePriceRaw + 50_000_000n)
          .encrypt();
        const txA = await poolOwner.submitBlindOrder(
          ethers.hexlify(encA.handles[0]),
          ethers.hexlify(encA.handles[1]),
          ethers.hexlify(encA.handles[2]),
          ethers.hexlify(encA.inputProof)
        );
        await txA.wait();
        steps.push({
          step: "1a. Trader A Blind Order (BUY 0.25 cWBNB)",
          txHash: txA.hash,
          url: bscTxUrl(txA.hash),
          detail: "Encrypted ebool=true submitted into batch",
        });
      }

      // Add opposing Trader B blind SELL order ONLY if batch is still within window, < 32 total orders, and Trader B < 4 orders
      const updatedMeta = await poolOwner.getBatchMeta(batchId);
      const stillInWindow = Math.floor(Date.now() / 1000) <= Number(updatedMeta.closesAt);
      const traderBOrders = traderB ? Number(await poolOwner.traderOrdersInBatch(batchId, traderB.address)) : 4;
      if (poolB && traderB && stillInWindow && Number(updatedMeta.orderCount) < 32 && traderBOrders < 4) {
        const encB = await fhe
          .createEncryptedInput(poolAddr, traderB.address)
          .addBool(false)
          .add64(200_000n) // 0.20 cWBNB SELL
          .add64(oraclePriceRaw > 50_000_000n ? oraclePriceRaw - 50_000_000n : 1_000_000n)
          .encrypt();
        const txB = await poolB.submitBlindOrder(
          ethers.hexlify(encB.handles[0]),
          ethers.hexlify(encB.handles[1]),
          ethers.hexlify(encB.handles[2]),
          ethers.hexlify(encB.inputProof)
        );
        await txB.wait();
        steps.push({
          step: "1. Counterparty Trader B Blind Order (SELL 0.20 cWBNB)",
          txHash: txB.hash,
          url: bscTxUrl(txB.hash),
          detail: "Counterparty Trader B encrypted ebool=false blind order added to batch",
        });
      }

      const txReq = await poolOwner.requestBatchSettlement(batchId);
      await txReq.wait();
      steps.push({
        step: `2. Homomorphic CoW Netting & 1-Bit KMS Request (Batch #${batchId})`,
        txHash: txReq.hash,
        url: bscTxUrl(txReq.hash),
        detail: "FHE.makePubliclyDecryptable(batchFeasible) emitted on BSC Testnet",
      });
      meta = await poolOwner.getBatchMeta(batchId);
    }

    // Round-8 FIX: Handle OblivionPool v4.0 settlement-time Chainlink deviation auto-refund (`state === 4`) gracefully!
    // If Chainlink BNB/USD moved > 2% during the open window, requestBatchSettlement() auto-refunds the batch to protect Hidden LP.
    if (Number(meta.state) === 4) {
      const orderCount = Number(meta.orderCount);
      let refundedClaims = 0;
      for (let i = 0; i < orderCount; i++) {
        const ord = await poolOwner.getOrderMeta(batchId, i);
        if (ord.claimed) continue;
        const addr = String(ord.trader).toLowerCase();
        if (addr === ownerWallet.address.toLowerCase()) {
          const txC = await poolOwner.claimOrder(batchId, i);
          await txC.wait();
          refundedClaims++;
        } else if (traderB && poolB && addr === traderB.address.toLowerCase()) {
          const txC = await poolB.claimOrder(batchId, i);
          await txC.wait();
          refundedClaims++;
        }
      }
      const openedNext = await openNextSmart(oraclePriceRaw);
      steps.push({
        step: `2. On-Chain Chainlink Deviation Guard Auto-Refunded Batch #${batchId} (${refundedClaims} order(s) refunded)`,
        detail: "Live Chainlink BNB/USD moved >2% from batch oracle — Hidden LP protected from stale-price arbitrage!",
      });
      steps.push({
        step: `3. Opened Fresh Batch #${openedNext.batchId} (On-Chain Chainlink BNB/USD = $${openedNext.oracleUsd.toFixed(2)})`,
        txHash: openedNext.txHash,
        url: bscTxUrl(openedNext.txHash),
        detail: "Ready for new blind orders at current Chainlink spot price",
      });
      return NextResponse.json({
        ok: true,
        settledBatchId: batchId,
        newOpenBatchId: openedNext.batchId,
        newOraclePriceUsd: openedNext.oracleUsd,
        feasibleHandle: ethers.ZeroHash,
        kmsDecryptedBit: false,
        kmsProofBytes: 0,
        kmsLatencyMs: 0,
        steps,
      });
    }

    if (Number(meta.state) !== 2) {
      return NextResponse.json(
        { ok: false, error: `Batch #${batchId} is in unexpected state ${meta.state}` },
        { status: 409 }
      );
    }

    const outcomeHandle = String(meta.outcomeHandle);
    const tKms0 = Date.now();
    let pubDec: { clearValues: Record<string, bigint | boolean | string>; decryptionProof: string } | null = null;
    for (let attempt = 1; attempt <= 12; attempt++) {
      try {
        pubDec = await fhe.publicDecrypt([outcomeHandle]);
        if (pubDec?.decryptionProof) break;
      } catch {
        // KMS signing in progress
      }
      await sleep(2500);
    }
    if (!pubDec?.decryptionProof) {
      return NextResponse.json(
        {
          ok: false,
          error: "Zama KMS is still signing this batch's 6-bit clearing outcome proof — click again in 10 seconds to finalize!",
          feasibleHandle: outcomeHandle,
          steps,
        },
        { status: 202 }
      );
    }

    const kmsMs = Date.now() - tKms0;
    const rawVal =
      pubDec.clearValues?.[outcomeHandle] ??
      pubDec.clearValues?.[outcomeHandle.toLowerCase()] ??
      Object.values(pubDec.clearValues || {})[0];
    const packedOutcome = Number(rawVal);
    const clearingTick = packedOutcome >> 3;
    const heavyScaleQuart = packedOutcome & 7;
    const clearFeasible = heavyScaleQuart > 0;
    const proofBytes = (pubDec.decryptionProof.length - 2) / 2;

    const txFin = await poolOwner.finalizeBatchSettlement(batchId, packedOutcome, pubDec.decryptionProof);
    await txFin.wait();
    steps.push({
      step: `3. Zama KMS 6-Bit Uniform Clearing Finalization (FHE.checkSignatures)`,
      txHash: txFin.hash,
      url: bscTxUrl(txFin.hash),
      detail: `Decrypted packedOutcome=${packedOutcome} (tick=${clearingTick}, heavyScale=${heavyScaleQuart * 25}%, ${proofBytes}-byte threshold proof in ${kmsMs}ms)`,
    });

    // Auto-claim all demo orders belonging to Trader A / Trader B so vault balances recycle cleanly
    const finalMeta = await poolOwner.getBatchMeta(batchId);
    const totalOrds = Number(finalMeta.orderCount);
    let claimedCount = 0;
    for (let i = 0; i < totalOrds; i++) {
      const o = await poolOwner.getOrderMeta(batchId, i);
      if (o.claimed) continue;
      const addr = String(o.trader).toLowerCase();
      if (addr === ownerWallet.address.toLowerCase()) {
        const txC = await poolOwner.claimOrder(batchId, i);
        await txC.wait();
        claimedCount++;
      } else if (traderB && poolB && addr === traderB.address.toLowerCase()) {
        const txC = await poolB.claimOrder(batchId, i);
        await txC.wait();
        claimedCount++;
      }
    }
    if (claimedCount > 0) {
      steps.push({
        step: `4. Auto-Claimed ${claimedCount} Settled Encrypted Order(s)`,
        detail: "Encrypted outputs credited back to shielded vaults (zero trapped demo liquidity)",
      });
    }

    // Open next batch synced directly from ON-CHAIN Chainlink BNB/USD (`0n` when feed bound!)
    const openedNext = await openNextSmart(oraclePriceRaw);
    const newBatchId = openedNext.batchId;
    const nextPriceUsd = openedNext.oracleUsd;
    steps.push({
      step: `5. Opened Batch #${newBatchId} (On-Chain Chainlink BNB/USD = $${nextPriceUsd.toFixed(2)})`,
      txHash: openedNext.txHash,
      url: bscTxUrl(openedNext.txHash),
      detail: "Ready for new blind orders immediately",
    });

    return NextResponse.json({
      ok: true,
      settledBatchId: batchId,
      newOpenBatchId: newBatchId,
      newOraclePriceUsd: nextPriceUsd,
      feasibleHandle: outcomeHandle,
      kmsDecryptedBit: clearFeasible,
      clearingTick,
      heavyScaleQuart,
      kmsProofBytes: proofBytes,
      kmsLatencyMs: kmsMs,
      steps,
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: sanitizeRpcError(err) }, { status: 500 });
  } finally {
    provider?.destroy();
  }
}
