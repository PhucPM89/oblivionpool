import { NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, STATE_LABELS, ZAMA_BSC_CONFIG } from "@/lib/oblivion";

export const dynamic = "force-dynamic";

let cachedState: { ts: number; data: Record<string, unknown> } | null = null;
const STATE_CACHE_TTL_MS = 3_000;

export async function GET() {
  if (cachedState && Date.now() - cachedState.ts < STATE_CACHE_TTL_MS) {
    return NextResponse.json(cachedState.data);
  }
  const provider = new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl, 97, { staticNetwork: true });
  try {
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
    const startBatch = Math.max(1, totalBatches - 5);
    const batchIds: number[] = [];
    for (let id = totalBatches; id >= startBatch; id--) batchIds.push(id);

    // Round-6 LOW-MEDIUM FIX: Parallelize batch + order RPC fetches via Promise.all instead of 90 sequential awaits!
    const batches = await Promise.all(
      batchIds.map(async (id) => {
        const [meta, analytics, tickPricesRaw] = await Promise.all([
          pool.getBatchMeta(id),
          pool.getBatchEncryptedAnalytics(id),
          pool.getBatchTickPrices(id),
        ]);
        const orderCount = Number(meta.orderCount);
        const orderIndices = Array.from({ length: Math.min(orderCount, 32) }, (_, j) => j);
        const orders = await Promise.all(
          orderIndices.map(async (j) => {
            const o = await pool.getOrderMeta(id, j);
            return {
              index: j,
              trader: o.trader,
              isBuyHandle: o.isBuy,
              effectiveBaseHandle: o.lotCount,
              quoteAtMidHandle: o.limitPrice,
              feeQuoteHandle: o.lockedQuote,
              claimed: Boolean(o.claimed),
            };
          })
        );
        return {
          id,
          oraclePrice: Number(meta.oraclePrice) / 1e6,
          oraclePriceRaw: meta.oraclePrice.toString(),
          tickPrices: (tickPricesRaw as bigint[]).map((t) => Number(t) / 1e6),
          clearingTick: Number(meta.clearingTick),
          clearingPrice: Number(meta.clearingPrice) / 1e6,
          heavyScaleQuart: Number(meta.heavyScaleQuart),
          openedAt: Number(meta.openedAt),
          closesAt: Number(meta.closesAt),
          settlementRequestedAt: Number(meta.settlementRequestedAt),
          orderCount,
          stateCode: Number(meta.state),
          state: STATE_LABELS[Number(meta.state)] || "Unknown",
          feasibleHandle: meta.outcomeHandle,
          outcomeHandle: meta.outcomeHandle,
          analyticsHandles: {
            matchedBase: analytics.matchedBase,
            netBaseImbalance: analytics.netBaseImbalance,
            totalFeeQuote: analytics.totalFeeQuote,
          },
          orders,
        };
      })
    );

    const payload = {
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
    };
    cachedState = { ts: Date.now(), data: payload };
    return NextResponse.json(payload);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  } finally {
    provider.destroy();
  }
}
