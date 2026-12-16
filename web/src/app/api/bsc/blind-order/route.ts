import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";
import { POOL_ABI, ZAMA_BSC_CONFIG, bscTxUrl } from "@/lib/oblivion";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

let lastRelayedMs = 0;
let cachedFheInstance: unknown = null;

async function getFheInstance() {
  if (cachedFheInstance) return cachedFheInstance as {
    createEncryptedInput: (contractAddr: string, userAddr: string) => {
      addBool: (v: boolean) => {
        add64: (v: bigint) => {
          add64: (v: bigint) => {
            encrypt: () => Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }>;
          };
        };
      };
    };
  };
  const { createInstance } = await import("@zama-fhe/relayer-sdk/node");
  cachedFheInstance = await createInstance({
    aclContractAddress: ZAMA_BSC_CONFIG.aclContractAddress,
    kmsContractAddress: ZAMA_BSC_CONFIG.kmsContractAddress,
    inputVerifierContractAddress: ZAMA_BSC_CONFIG.inputVerifierContractAddress,
    verifyingContractAddressDecryption: ZAMA_BSC_CONFIG.verifyingContractAddressDecryption,
    verifyingContractAddressInputVerification: ZAMA_BSC_CONFIG.verifyingContractAddressInputVerification,
    chainId: ZAMA_BSC_CONFIG.chainId,
    gatewayChainId: ZAMA_BSC_CONFIG.gatewayChainId,
    network: ZAMA_BSC_CONFIG.rpcUrl,
    relayerUrl: ZAMA_BSC_CONFIG.relayerUrl,
  });
  return cachedFheInstance as {
    createEncryptedInput: (contractAddr: string, userAddr: string) => {
      addBool: (v: boolean) => {
        add64: (v: bigint) => {
          add64: (v: bigint) => {
            encrypt: () => Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }>;
          };
        };
      };
    };
  };
}

export async function POST(req: NextRequest) {
  try {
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

    const body = await req.json();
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

    lastRelayedMs = now;

    const baseMicro = BigInt(Math.round(baseWbnb * 1_000_000));
    const limitMicro = BigInt(Math.round(limitUsd * 1_000_000));

    const provider = new ethers.JsonRpcProvider(ZAMA_BSC_CONFIG.rpcUrl);
    const wallet = new ethers.Wallet(rawKey, provider);
    const poolAddr = ZAMA_BSC_CONFIG.contracts.oblivionPool;
    const pool = new ethers.Contract(poolAddr, POOL_ABI, wallet);

    const curBatchId = Number(await pool.currentBatchId());
    const meta = await pool.getBatchMeta(curBatchId);
    if (Number(meta.state) !== 1) {
      return NextResponse.json(
        { ok: false, error: `Current Batch #${curBatchId} is not Open (state=${meta.state}).` },
        { status: 409 }
      );
    }

    const t0 = Date.now();
    const fhe = await getFheInstance();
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

    const updatedMeta = await pool.getBatchMeta(curBatchId);
    const orderIndex = Math.max(0, Number(updatedMeta.orderCount) - 1);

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
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
