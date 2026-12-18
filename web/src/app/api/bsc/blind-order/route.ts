import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG, bscTxUrl } from "@/lib/oblivion";
import { getBscFheInstance } from "@/lib/fheServer";
import { createBscProvider, isAllowedPostOrigin, sanitizeRpcError } from "@/lib/bscProvider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

let lastRelayedMs = 0;

export async function POST(req: NextRequest) {
  let provider: ethers.JsonRpcProvider | null = null;
  try {
    if (!isAllowedPostOrigin(req)) {
      return NextResponse.json({ ok: false, error: "Forbidden cross-origin request." }, { status: 403 });
    }
    const rawKey = (process.env.RELAYER_PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY || "").trim();
    if (!rawKey) {
      return NextResponse.json(
        { ok: false, error: "Gasless Testnet Relayer not configured on this deployment." },
        { status: 503 }
      );
    }

    const now = Date.now();
    if (now - lastRelayedMs < 10_000) {
      const waitSec = Math.ceil((10_000 - (now - lastRelayedMs)) / 1000);
      return NextResponse.json(
        { ok: false, error: `Rate limit active — please wait ${waitSec}s before next live FHE order.` },
        { status: 429 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON request body." }, { status: 400 });
    }
    const isBuy = Boolean(body?.isBuy);
    const baseWbnb = Number(body?.baseAmountWbnb ?? 0.25);
    const limitUsd = Number(body?.limitPriceUsd ?? (isBuy ? 620 : 580));

    if (!Number.isFinite(baseWbnb) || baseWbnb < 0.05 || baseWbnb > 1.5) {
      return NextResponse.json(
        { ok: false, error: "Demo order size must be between 0.05 and 1.50 cWBNB." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(limitUsd) || limitUsd < 100 || limitUsd > 2000) {
      return NextResponse.json(
        { ok: false, error: "Limit price must be between $100 and $2,000." },
        { status: 400 }
      );
    }

    const baseMicro = BigInt(Math.round(baseWbnb * 1_000_000));
    const limitMicro = BigInt(Math.round(limitUsd * 1_000_000));

    provider = createBscProvider();
    const wallet = new ethers.Wallet(rawKey, provider);
    const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
    const pool = new ethers.Contract(poolAddr, POOL_ABI, wallet);

    const curBatchId = Number(await pool.currentBatchId());
    const [meta, traderCount] = await Promise.all([
      pool.getBatchMeta(curBatchId),
      pool.traderOrdersInBatch(curBatchId, wallet.address),
    ]);
    if (Number(meta.state) !== 1) {
      return NextResponse.json(
        { ok: false, error: `Current Batch #${curBatchId} is not Open (state=${meta.state}). Click '1-Click KMS Settle' to open the next batch.` },
        { status: 409 }
      );
    }
    if (Math.floor(Date.now() / 1000) > Number(meta.closesAt)) {
      return NextResponse.json(
        { ok: false, error: `Current Batch #${curBatchId} window has closed. Click '1-Click KMS Settle' to settle & roll over.` },
        { status: 409 }
      );
    }
    if (Number(meta.orderCount) >= 32 || Number(traderCount) >= 4) {
      return NextResponse.json(
        { ok: false, error: `Batch #${curBatchId} reached per-trader cap (${Number(traderCount)}/4) or batch limit (${Number(meta.orderCount)}/32). Click '1-Click KMS Settle' first!` },
        { status: 409 }
      );
    }

    // Round-6 HIGH-3 FIX: Consume cooldown ONLY after all pre-flight validations succeed!
    lastRelayedMs = now;

    const t0 = Date.now();
    const fhe = await getBscFheInstance();
    const enc = await fhe
      .createEncryptedInput(poolAddr, wallet.address)
      .addBool(isBuy)
      .add64(baseMicro)
      .add64(limitMicro)
      .encrypt();
    const encryptMs = Date.now() - t0;

    const hIsBuy = ethers.hexlify(enc.handles[0]);
    const hBase = ethers.hexlify(enc.handles[1]);
    const hLimit = ethers.hexlify(enc.handles[2]);
    const proofHex = ethers.hexlify(enc.inputProof);

    const tx = await pool.submitBlindOrder(hIsBuy, hBase, hLimit, proofHex);
    const receipt = await tx.wait();

    let orderIndex = 0;
    const iface = new ethers.Interface(POOL_ABI);
    for (const log of receipt?.logs ?? []) {
      try {
        const parsed = iface.parseLog(log);
        if (parsed?.name === "BlindOrderSubmitted") {
          orderIndex = Number(parsed.args.orderIndex);
          break;
        }
      } catch {}
    }

    return NextResponse.json({
      ok: true,
      txHash: tx.hash,
      bscScanUrl: bscTxUrl(tx.hash),
      blockNumber: receipt?.blockNumber ?? null,
      gasUsed: receipt?.gasUsed?.toString() ?? null,
      batchId: curBatchId,
      orderIndex,
      relayerTrader: wallet.address,
      encryptMs,
      encryptedInputs: {
        isBuyHandle: hIsBuy,
        baseAmountHandle: hBase,
        limitPriceHandle: hLimit,
        inputProofBytes: enc.inputProof.length,
      },
      plaintextSummary: {
        direction: isBuy ? "BUY cWBNB" : "SELL cWBNB",
        sizeWbnb: baseWbnb,
        limitPriceUsd: limitUsd,
        oraclePriceUsd: Number(meta.oraclePrice) / 1e6,
        limitCheckExpected: isBuy
          ? limitUsd >= Number(meta.oraclePrice) / 1e6
            ? "PASS (fills at oracle)"
            : "SILENTLY CLAMPED TO 0 (Audit Fix #4 — zero direction leak!)"
          : limitUsd <= Number(meta.oraclePrice) / 1e6
            ? "PASS (fills at oracle)"
            : "SILENTLY CLAMPED TO 0 (Audit Fix #4 — zero direction leak!)",
      },
    });
  } catch (err: unknown) {
    return NextResponse.json({ ok: false, error: sanitizeRpcError(err) }, { status: 500 });
  } finally {
    provider?.destroy();
  }
}
