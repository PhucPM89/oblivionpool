import { NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, STATE_LABELS, ZAMA_BSC_CONFIG } from "@/lib/oblivion";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const provider = new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl);
    const pool = new ethers.Contract(ZAMA_BSC_CONFIG.contracts.oblivionPool, POOL_ABI, provider);

    const [blockNumber, curBatchId, feeBps, lpTreasury, activePending, lpInv] = await Promise.all([
      provider.getBlockNumber(),
      pool.currentBatchId(),
      pool.feeBps(),
      pool.lpTreasury(),
      pool.activePendingBatches(),
      pool.getLpInventoryHandles(),
    ]);

    const totalBatches = Number(curBatchId);
    const batches = [];
    const startBatch = Math.max(1, totalBatches - 5);

    for (let id = totalBatches; id >= startBatch; id--) {
      const [meta, analytics] = await Promise.all([
        pool.getBatchMeta(id),
        pool.getBatchEncryptedAnalytics(id),
      ]);

      const orderCount = Number(meta.orderCount);
      const orders = [];
      for (let j = 0; j < Math.min(orderCount, 12); j++) {
        const o = await pool.getOrderMeta(id, j);
        orders.push({
          index: j,
          trader: o.trader,
          isBuyHandle: o.isBuy,
          effectiveBaseHandle: o.effectiveBase,
          quoteAtMidHandle: o.quoteAtMid,
          feeQuoteHandle: o.feeQuote,
          claimed: Boolean(o.claimed),
        });
      }

      batches.push({
        id,
        oraclePrice: Number(meta.oraclePrice) / 1e6,
        oraclePriceRaw: meta.oraclePrice.toString(),
        openedAt: Number(meta.openedAt),
        closesAt: Number(meta.closesAt),
        settlementRequestedAt: Number(meta.settlementRequestedAt),
        orderCount,
        stateCode: Number(meta.state),
        state: STATE_LABELS[Number(meta.state)] || "Unknown",
        feasibleHandle: meta.feasibleHandle,
        analyticsHandles: {
          matchedBase: analytics.matchedBase,
          netBaseImbalance: analytics.netBaseImbalance,
          totalFeeQuote: analytics.totalFeeQuote,
        },
        orders,
      });
    }

    return NextResponse.json({
      ok: true,
      chainId: 97,
      blockNumber,
      fetchedAt: new Date().toISOString(),
      poolAddress: ZAMA_BSC_CONFIG.contracts.oblivionPool,
      cQuoteAddress: ZAMA_BSC_CONFIG.contracts.cQuote_cUSDCMock,
      cBaseAddress: ZAMA_BSC_CONFIG.contracts.cBase_cWBNB,
      lpTreasury,
      feeBps: Number(feeBps),
      currentBatchId: totalBatches,
      activePendingBatches: Number(activePending),
      lpInventoryHandles: {
        quote: lpInv.invQuote,
        base: lpInv.invBase,
      },
      batches,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
